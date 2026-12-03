// Moonweave accounts and game saves, using Firebase (Google sign-in + Firestore).
//
// Games save through window.Moonweave.saves:
//   await Moonweave.saves.load('molopony')        -> the saved string, or null
//   await Moonweave.saves.save('molopony', data)  -> data is a string (e.g. JSON)
//
// Signed in: saves go to the player's account (Firestore: users/<uid>/saves/<game>), with a
// copy kept on the device so loading is quick and still works offline.
// Signed out: saves stay on this device only.
// On sign-in, saves made on this device as a guest are moved into the account (newest wins).

const SDK = 'https://www.gstatic.com/firebasejs/13.2.0/';
const firebaseConfig = {
  apiKey: 'AIzaSyB2RVqg7TdtzAPlLzL2gsIAgfnaFzCGlNM',
  authDomain: 'moonweave-games.firebaseapp.com',
  projectId: 'moonweave-games',
  storageBucket: 'moonweave-games.firebasestorage.app',
  messagingSenderId: '595406938290',
  appId: '1:595406938290:web:b055e9b06cd5969ab329ab',
};

const GAME_ID = /^[a-z0-9-]{1,40}$/;     // Must match firestore.rules.
const MAX_SAVE_LENGTH = 900_000;         // Firestore documents are limited to about 1 MB.
const CLOUD_SAVE_DELAY = 3000;           // Group rapid saves into one write.
const LOCAL_PREFIX = 'moonweave-save:';  // moonweave-save:<guest|uid>:<game>

const toggle = document.querySelector('#account-toggle');
const panel = document.querySelector('#account-panel');
const personIcon = toggle.querySelector('.account-avatar svg').cloneNode(true);
const listeners = new Set();
const pendingCloud = new Map();          // game -> { data, timer }

let firebase = null;                     // { auth, authApi } once loaded
let firestore = null;                    // { db, api }, loaded the first time it's needed
let user = null;
let switching = Promise.resolve();       // Moving guest saves into an account.
let resolveReady;
const ready = new Promise(resolve => { resolveReady = resolve; });

// ---------- Saves on this device ----------

function owner() {
  return user ? user.uid : 'guest';
}

function readLocal(who, game) {
  try {
    const saved = JSON.parse(localStorage.getItem(LOCAL_PREFIX + who + ':' + game));
    return saved && typeof saved.data === 'string' ? saved : null;
  } catch {
    return null;
  }
}

function writeLocal(who, game, data, updatedAt = Date.now()) {
  try {
    localStorage.setItem(LOCAL_PREFIX + who + ':' + game, JSON.stringify({ data, updatedAt }));
  } catch (error) {
    console.warn('Moonweave: could not save on this device.', error);
  }
}

function localKeys(who) {
  const prefix = LOCAL_PREFIX + who + ':';
  const keys = [];
  try {
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index);
      if (key?.startsWith(prefix)) keys.push(key);
    }
  } catch {}
  return keys.map(key => ({ key, game: key.slice(prefix.length) }));
}

function forgetLocal(who) {
  for (const { key } of localKeys(who)) {
    try { localStorage.removeItem(key); } catch {}
  }
}

// ---------- Saves in the account ----------

async function getFirestore() {
  if (!firestore) {
    const api = await import(SDK + 'firebase-firestore.js');
    firestore = { api, db: api.getFirestore() };
  }
  return firestore;
}

async function saveRef(uid, game) {
  const { api, db } = await getFirestore();
  return api.doc(db, 'users', uid, 'saves', game);
}

async function readCloud(uid, game) {
  const { api } = await getFirestore();
  const snapshot = await api.getDoc(await saveRef(uid, game));
  if (!snapshot.exists()) return null;
  const { data, updatedAt } = snapshot.data();
  return { data, updatedAt: updatedAt?.toMillis?.() ?? 0 };
}

async function writeCloud(uid, game, data) {
  const { api } = await getFirestore();
  await api.setDoc(await saveRef(uid, game), { data, updatedAt: api.serverTimestamp() });
}

function queueCloudSave(game, data) {
  const uid = user.uid;
  const pending = pendingCloud.get(game);
  if (pending) clearTimeout(pending.timer);
  const timer = setTimeout(() => flushCloudSave(game), CLOUD_SAVE_DELAY);
  pendingCloud.set(game, { uid, data, timer });
}

async function flushCloudSave(game) {
  const pending = pendingCloud.get(game);
  if (!pending) return;
  clearTimeout(pending.timer);
  pendingCloud.delete(game);
  try {
    await writeCloud(pending.uid, game, pending.data);
  } catch (error) {
    // Kept on the device; it's uploaded again the next time this game saves or loads.
    console.warn('Moonweave: could not save to your account right now.', error);
    if (user?.uid === pending.uid) markUnsynced(pending.uid, game);
  }
}

function flushAllCloudSaves() {
  return Promise.all([...pendingCloud.keys()].map(flushCloudSave));
}

function markUnsynced(uid, game) {
  try { localStorage.setItem(`moonweave-unsynced:${uid}:${game}`, '1'); } catch {}
}

async function retryUnsynced(uid, game) {
  const key = `moonweave-unsynced:${uid}:${game}`;
  try {
    if (localStorage.getItem(key) !== '1') return;
    const local = readLocal(uid, game);
    if (local) await writeCloud(uid, game, local.data);
    localStorage.removeItem(key);
  } catch {}
}

// Move saves made as a guest on this device into the account. The newer copy wins.
async function moveGuestSaves(uid) {
  for (const { key, game } of localKeys('guest')) {
    const guest = readLocal('guest', game);
    if (!guest || !GAME_ID.test(game)) continue;
    try {
      const cloud = await readCloud(uid, game);
      if (!cloud || guest.updatedAt > cloud.updatedAt) {
        await writeCloud(uid, game, guest.data);
        writeLocal(uid, game, guest.data, guest.updatedAt);
      }
      localStorage.removeItem(key);
    } catch (error) {
      console.warn(`Moonweave: could not move ${game} progress into your account yet.`, error);
    }
  }
}

// ---------- The API games use ----------

function checkGame(game) {
  if (!GAME_ID.test(game)) throw new Error(`Moonweave: "${game}" isn't a valid game id (use a-z, 0-9 and -).`);
}

async function load(game) {
  checkGame(game);
  // Wait until we know whether someone is signed in (this also finishes if sign-in can't load),
  // so a game never starts on guest progress and then saves it over the account's.
  await ready;
  await switching;
  if (!user) return readLocal('guest', game)?.data ?? null;

  const uid = user.uid;
  await retryUnsynced(uid, game);
  try {
    const cloud = await readCloud(uid, game);
    if (cloud) writeLocal(uid, game, cloud.data, cloud.updatedAt);
    return cloud ? cloud.data : null;
  } catch (error) {
    console.warn('Moonweave: using the copy on this device; your account could not be reached.', error);
    return readLocal(uid, game)?.data ?? null;
  }
}

async function save(game, data) {
  checkGame(game);
  if (typeof data !== 'string') throw new TypeError('Moonweave: save data must be a string.');
  if (data.length > MAX_SAVE_LENGTH) throw new RangeError('Moonweave: save data is too large.');
  await switching;
  writeLocal(owner(), game, data);
  if (user) queueCloudSave(game, data);
}

window.Moonweave = {
  ...window.Moonweave,
  saves: { load, save, flush: flushAllCloudSaves },
  account: {
    // Never the Google name or photo: only the username and picture the player chose.
    get user() { return user && { username: profile?.username ?? null, avatar: profile?.avatar ? { ...profile.avatar } : null }; },
    onChange(listener) { listeners.add(listener); return () => listeners.delete(listener); },
  },
};

// Upload anything waiting before the page closes or the phone switches apps.
document.addEventListener('visibilitychange', () => { if (document.hidden) void flushAllCloudSaves(); });
window.addEventListener('pagehide', () => void flushAllCloudSaves());

// ---------- Sign in, sign out and delete ----------

async function loadFirebase() {
  const [{ initializeApp }, authApi] = await Promise.all([
    import(SDK + 'firebase-app.js'),
    import(SDK + 'firebase-auth.js'),
  ]);
  initializeApp(firebaseConfig);
  const auth = authApi.getAuth();
  firebase = { auth, authApi };
  let first = true;
  authApi.onAuthStateChanged(auth, next => {
    const changed = !first && (next?.uid ?? null) !== (user?.uid ?? null);
    const previous = user;
    user = next;
    if (next?.uid !== previous?.uid) {
      profile = null;
      editing = null;
    }
    if (next && (first || changed)) switching = moveGuestSaves(next.uid).catch(() => {});
    if (!next && previous) forgetLocal(previous.uid); // Signed out: remove that account's copies here.
    first = false;
    resolveReady();
    if (!next) rememberHint();
    render();
    if (next) {
      const uid = next.uid;
      loadProfile(uid).then(loaded => {
        if (user?.uid !== uid) return;
        profile = loaded;
        rememberHint();
        render();
      }).catch(error => console.warn('Moonweave: could not load your profile right now.', error));
    }
    if (changed) {
      switching.then(() => {
        listeners.forEach(listener => listener(window.Moonweave.account.user));
        window.dispatchEvent(new CustomEvent('moonweave:accountchange'));
      });
    }
  });
}

async function signIn() {
  const { auth, authApi } = firebase;
  const provider = new authApi.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    await authApi.signInWithPopup(auth, provider);
  } catch (error) {
    if (error.code === 'auth/popup-blocked') return authApi.signInWithRedirect(auth, provider);
    if (error.code === 'auth/popup-closed-by-user' || error.code === 'auth/cancelled-popup-request') return;
    throw error;
  }
}

async function signOut() {
  await flushAllCloudSaves();
  await firebase.authApi.signOut(firebase.auth);
}

async function deleteAccount() {
  const { auth, authApi } = firebase;
  const uid = user.uid;
  // Confirm it's really them first (Google requires a recent sign-in to delete an account),
  // so nothing is removed if they cancel.
  await authApi.reauthenticateWithPopup(auth.currentUser, new authApi.GoogleAuthProvider());
  pendingCloud.forEach(pending => clearTimeout(pending.timer));
  pendingCloud.clear();
  const { api, db } = await getFirestore();
  const saves = await api.getDocs(api.collection(db, 'users', uid, 'saves'));
  await Promise.all(saves.docs.map(save => api.deleteDoc(save.ref)));
  await api.deleteDoc(api.doc(db, 'users', uid)); // The username and picture.
  await authApi.deleteUser(auth.currentUser);
  forgetLocal(uid);
}

// ---------- Profiles: username and picture ----------
//
// Everyone gets a random username and picture on first sign-in, which they can change. The Google
// name and photo are never shown. Stored at users/<uid> as { username, avatar: { icon, colour } }.

const AVATAR_ICONS = {
  moon: '<path d="M18.2 15.4A7.6 7.6 0 0 1 8.6 5.8a7.6 7.6 0 1 0 9.6 9.6Z"/>',
  star: '<path d="m12 3.5 2.5 5.3 5.8.7-4.3 4 1.1 5.8L12 16.5l-5.1 2.8L8 13.5l-4.3-4 5.8-.7Z"/>',
  planet: '<circle cx="12" cy="12" r="5"/><path d="M4.2 16.3c1.2 1.4 5.3.6 9.2-1.7s6.5-5.5 6.4-7.3c-.1-.8-1.4-1.1-3.3-.6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
  heart: '<path d="M12 19.5s-7-4.3-7-9.3A4 4 0 0 1 12 7.6a4 4 0 0 1 7 2.6c0 5-7 9.3-7 9.3Z"/>',
  bolt: '<path d="M13.2 3 6 13.2h5.3L10.6 21l7.4-10.3h-5.4Z"/>',
  flame: '<path d="M12 21a6 6 0 0 1-6-6c0-3.6 3-5.6 3.7-9.3 2.4 1.4 3.8 3.6 3.8 5.6.9-.8 1.4-2 1.4-3.2 1.9 1.7 3.1 4.2 3.1 6.9a6 6 0 0 1-6 6Z"/>',
  cat: '<path d="M5.5 4.5 9 8a8.6 8.6 0 0 1 6 0l3.5-3.5v8a6.5 6.5 0 0 1-13 0Z"/>',
  ghost: '<path d="M12 3.5a6.5 6.5 0 0 1 6.5 6.5v9.5l-2.2-1.6-2.1 1.6-2.2-1.6-2.2 1.6-2.1-1.6-2.2 1.6V10A6.5 6.5 0 0 1 12 3.5Z"/>',
  gem: '<path d="M7.5 4.5h9l3.8 4.8L12 19.8 3.7 9.3Z"/>',
  crown: '<path d="m3.5 8 4.4 3.8L12 5.5l4.1 6.3L20.5 8l-1.8 10H5.3Z"/>',
};
const AVATAR_COLOURS = {
  purple: '#b49aff', blue: '#8cbbff', teal: '#6fd3cb', green: '#93d6a0',
  amber: '#f2c66d', coral: '#f39a7b', rose: '#ef9fbe', slate: '#aab0c4',
};
const ADJECTIVES = ['Moonlit', 'Starry', 'Cosmic', 'Sleepy', 'Lucky', 'Brave', 'Quiet', 'Gentle', 'Swift', 'Clever',
  'Misty', 'Golden', 'Silver', 'Velvet', 'Dreamy', 'Cheerful', 'Bouncy', 'Sunny', 'Mellow', 'Daring'];
const NOUNS = ['Otter', 'Fox', 'Owl', 'Comet', 'Nebula', 'Panda', 'Badger', 'Lynx', 'Falcon', 'Rabbit',
  'Moth', 'Star', 'Orbit', 'Pebble', 'Wren', 'Hedgehog', 'Meteor', 'Koala', 'Puffin', 'Raven'];
const USERNAME = /^[A-Za-z0-9_]{3,20}$/; // Must match firestore.rules.

// Words a username can't contain. A small, simple list: it stops the obvious, not everything.
const BLOCKED_ANYWHERE = ['fuck', 'shit', 'cunt', 'nigg', 'fag', 'rape', 'whore', 'slut', 'bitch', 'penis',
  'vagina', 'porn', 'nazi', 'hitler', 'wank', 'twat', 'bollock', 'retard', 'piss', 'bastard', 'dildo', 'boob'];
const BLOCKED_WORDS = ['ass', 'arse', 'cum', 'tit', 'tits', 'dick', 'cock', 'sex', 'fanny', 'poo', 'pee', 'kkk'];

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function randomUsername() {
  return pick(ADJECTIVES) + pick(NOUNS) + (10 + Math.floor(Math.random() * 90));
}

function randomProfile() {
  return { username: randomUsername(), avatar: { icon: pick(Object.keys(AVATAR_ICONS)), colour: pick(Object.keys(AVATAR_COLOURS)) } };
}

function usernameProblem(name) {
  if (name.length < 3) return 'Usernames need at least 3 characters.';
  if (name.length > 20) return 'Usernames can be up to 20 characters.';
  if (!USERNAME.test(name)) return 'Use only letters, numbers and _ (no spaces).';
  const plain = name.toLowerCase().replace(/0/g, 'o').replace(/1/g, 'i').replace(/3/g, 'e')
    .replace(/4/g, 'a').replace(/5/g, 's').replace(/7/g, 't').replace(/_/g, '');
  const words = name.replace(/([a-z])([A-Z])/g, '$1 $2').split(/[^A-Za-z]+/).map(word => word.toLowerCase());
  if (BLOCKED_ANYWHERE.some(word => plain.includes(word)) || words.some(word => BLOCKED_WORDS.includes(word))) {
    return 'Please choose a different username.';
  }
  return '';
}

function validProfile(data) {
  return data && typeof data.username === 'string' && USERNAME.test(data.username) &&
    AVATAR_ICONS[data.avatar?.icon] && AVATAR_COLOURS[data.avatar?.colour];
}

let profile = null; // The signed-in player's { username, avatar }.

async function loadProfile(uid) {
  const { api, db } = await getFirestore();
  const ref = api.doc(db, 'users', uid);
  const snapshot = await api.getDoc(ref);
  const data = snapshot.exists() ? snapshot.data() : null;
  if (validProfile(data)) return { username: data.username, avatar: { icon: data.avatar.icon, colour: data.avatar.colour } };
  const fresh = randomProfile();
  await api.setDoc(ref, { ...fresh, updatedAt: api.serverTimestamp() });
  return fresh;
}

async function saveProfile(next) {
  const { api, db } = await getFirestore();
  await api.setDoc(api.doc(db, 'users', user.uid), { ...next, updatedAt: api.serverTimestamp() });
  profile = next;
  rememberHint();
}

function avatarElement(avatar, className = 'profile-avatar') {
  const element = document.createElement('span');
  element.className = className;
  element.style.setProperty('--avatar', AVATAR_COLOURS[avatar?.colour] || AVATAR_COLOURS.slate);
  element.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${AVATAR_ICONS[avatar?.icon] || AVATAR_ICONS.moon}</svg>`;
  return element;
}

// ---------- Header button and panel ----------
//
// The button is drawn straight away from what this device remembers (signed in or not, and the
// username and picture), then corrected if needed once Firebase confirms who's signed in.

const HINT_KEY = 'moonweave-account-hint';
let shownKey;
let editing = null; // While editing: { username, avatar } being chosen.

function readHint() {
  try {
    const hint = JSON.parse(localStorage.getItem(HINT_KEY));
    return validProfile(hint) && typeof hint.uid === 'string' ? hint : null;
  } catch {
    return null;
  }
}

function rememberHint() {
  try {
    if (user && profile) localStorage.setItem(HINT_KEY, JSON.stringify({ uid: user.uid, ...profile }));
    else if (!user) localStorage.removeItem(HINT_KEY);
  } catch {}
}

function showPanel(open) {
  panel.hidden = !open;
  toggle.setAttribute('aria-expanded', String(open));
  if (!open && editing) {
    editing = null;
    renderPanel();
  }
}

function setMessage(text) {
  const message = panel.querySelector('.account-message');
  if (message) {
    message.textContent = text;
    message.hidden = !text;
  }
}

async function run(button, action, failure) {
  button.disabled = true;
  setMessage('');
  try {
    await action();
  } catch (error) {
    if (error.code === 'auth/popup-closed-by-user' || error.code === 'auth/cancelled-popup-request') return;
    console.error(error);
    setMessage(error.code === 'auth/popup-blocked' ? 'Your browser blocked the sign-in window. Allow pop-ups and try again.'
      : error.code === 'auth/unauthorized-domain' ? 'Sign-in isn’t set up for this address yet.'
      : error.code === 'auth/network-request-failed' || error.code === 'unavailable'
        ? 'You seem to be offline. Try again in a moment.' : failure);
  } finally {
    if (button.isConnected) button.disabled = false;
  }
}

// What the header shows: the profile, or while it's loading, what this device remembers.
function shownProfile() {
  if (!user) return null;
  if (profile) return profile;
  const hint = readHint();
  return hint?.uid === user.uid ? hint : { username: '', avatar: null };
}

function render(shown = shownProfile()) {
  const key = JSON.stringify(shown ? [shown.username, shown.avatar] : null);
  if (key !== shownKey || toggle.hidden) {
    shownKey = key;
    const label = toggle.querySelector('.account-label');
    toggle.classList.toggle('is-signed-in', Boolean(shown));
    const avatar = toggle.querySelector('.account-avatar');
    avatar.replaceChildren(shown ? avatarElement(shown.avatar) : personIcon.cloneNode(true));
    label.textContent = shown ? (shown.username || 'Account') : 'Sign in';
    toggle.setAttribute('aria-label', shown ? `Account${shown.username ? ': ' + shown.username : ''}` : 'Sign in');
    toggle.hidden = false;
  }
  if (!editing) renderPanel(shown);
}

const GOOGLE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.5 12.3c0-.9-.1-1.5-.2-2.2H12v4.2h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.6Z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24Z"/><path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1Z"/><path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.8 3.6-4.9 6.7-4.9Z"/></svg>';
const DICE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3.5"/><circle cx="9" cy="9" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="15" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="9" r="1.2" fill="currentColor" stroke="none"/><circle cx="9" cy="15" r="1.2" fill="currentColor" stroke="none"/></svg>';

function renderPanel(shown = shownProfile()) {
  if (editing) return renderEditor();
  if (!shown) {
    panel.innerHTML = `
      <h2>Save your progress</h2>
      <p>Sign in to keep your game progress in your account and pick it up on any device. It’s optional — you can always play without an account.</p>
      <p class="account-message" role="alert" hidden></p>
      <button class="account-button google" type="button" data-action="sign-in">${GOOGLE_ICON}Continue with Google</button>
      <div class="account-links"><a href="privacy/">Privacy</a></div>`;
    return;
  }
  panel.innerHTML = `
    <div class="account-profile">
      <div class="account-who"><h2></h2><p class="account-email"></p></div>
    </div>
    <button class="account-button" type="button" data-action="edit"${profile ? '' : ' disabled'}>Edit username and picture</button>
    <p class="account-note">Your game progress is saved to your account, so you can pick it up on any device. Only you can see your email.</p>
    <p class="account-message" role="alert" hidden></p>
    <button class="account-button" type="button" data-action="sign-out">Sign out</button>
    <div class="account-links">
      <a href="privacy/">Privacy</a>
      <button type="button" data-action="delete">Delete account</button>
    </div>`;
  panel.querySelector('.account-profile').prepend(avatarElement(shown.avatar, 'profile-avatar large'));
  panel.querySelector('h2').textContent = shown.username || 'Loading…';
  // Let a long email wrap before the @ rather than in the middle of a word.
  const email = user?.email || '';
  const at = email.indexOf('@');
  panel.querySelector('.account-email').replaceChildren(
    ...(at > 0 ? [email.slice(0, at), document.createElement('wbr'), email.slice(at)] : [email]));
}

function renderEditor() {
  panel.innerHTML = `
    <div class="account-profile"><h2>Edit profile</h2></div>
    <label class="field-label" for="account-username">Username</label>
    <div class="username-row">
      <input id="account-username" type="text" maxlength="20" autocomplete="off" autocapitalize="off" spellcheck="false" aria-describedby="account-username-help">
      <button class="icon-choice" type="button" data-action="shuffle" aria-label="Random username" title="Random username">${DICE_ICON}</button>
    </div>
    <p class="field-help" id="account-username-help">3–20 letters, numbers or _</p>
    <fieldset class="avatar-choices"><legend>Picture</legend><div class="icon-grid"></div></fieldset>
    <fieldset class="avatar-choices"><legend>Colour</legend><div class="colour-row"></div></fieldset>
    <p class="account-message" role="alert" hidden></p>
    <div class="edit-actions">
      <button class="account-button" type="button" data-action="cancel">Cancel</button>
      <button class="account-button primary" type="button" data-action="save-profile">Save</button>
    </div>`;
  panel.querySelector('.account-profile').prepend(avatarElement(editing.avatar, 'profile-avatar large'));
  const input = panel.querySelector('#account-username');
  input.value = editing.username;
  input.addEventListener('input', () => {
    editing.username = input.value.trim();
    setMessage('');
  });
  const icons = panel.querySelector('.icon-grid');
  for (const icon of Object.keys(AVATAR_ICONS)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'icon-choice';
    button.dataset.icon = icon;
    button.setAttribute('aria-label', icon[0].toUpperCase() + icon.slice(1));
    button.setAttribute('aria-pressed', String(icon === editing.avatar.icon));
    button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${AVATAR_ICONS[icon]}</svg>`;
    icons.append(button);
  }
  const colours = panel.querySelector('.colour-row');
  for (const [colour, value] of Object.entries(AVATAR_COLOURS)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'colour-choice';
    button.dataset.colour = colour;
    button.style.setProperty('--swatch', value);
    button.setAttribute('aria-label', colour[0].toUpperCase() + colour.slice(1));
    button.setAttribute('aria-pressed', String(colour === editing.avatar.colour));
    colours.append(button);
  }
}

function updateEditorPreview() {
  panel.querySelector('.profile-avatar')?.replaceWith(avatarElement(editing.avatar, 'profile-avatar large'));
  panel.querySelectorAll('[data-icon]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.icon === editing.avatar.icon)));
  panel.querySelectorAll('[data-colour]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.colour === editing.avatar.colour)));
}

panel.addEventListener('click', async event => {
  const choice = event.target.closest('[data-icon], [data-colour]');
  if (choice && editing) {
    if (choice.dataset.icon) editing.avatar.icon = choice.dataset.icon;
    if (choice.dataset.colour) editing.avatar.colour = choice.dataset.colour;
    return updateEditorPreview();
  }
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const action = button.dataset.action;

  if (action === 'edit' && profile) {
    editing = { username: profile.username, avatar: { ...profile.avatar } };
    renderEditor();
    return panel.querySelector('#account-username').focus();
  }
  if (action === 'shuffle') {
    editing.username = randomUsername();
    panel.querySelector('#account-username').value = editing.username;
    return setMessage('');
  }
  if (action === 'cancel') {
    editing = null;
    return renderPanel();
  }
  if (action === 'save-profile') {
    const problem = usernameProblem(editing.username);
    if (problem) {
      setMessage(problem);
      return panel.querySelector('#account-username').focus();
    }
    const next = { username: editing.username, avatar: { ...editing.avatar } };
    return run(button, async () => {
      await saveProfile(next);
      editing = null;
      render();
      listeners.forEach(listener => listener(window.Moonweave.account.user));
    }, 'Couldn’t save your profile. Please try again.');
  }

  if (!firebase) {
    button.disabled = true;
    await ready;
    if (button.isConnected) button.disabled = false;
    if (!firebase) return setMessage('Sign-in couldn’t load. Check your connection and reload the page.');
  }
  if (action === 'sign-in') {
    void run(button, signIn, 'Sign-in didn’t work. Please try again.');
  } else if (action === 'sign-out') {
    void run(button, signOut, 'Couldn’t sign out. Please try again.');
  } else if (action === 'delete') {
    if (!confirm('Delete your Moonweave account and all game progress saved to it? This can’t be undone.')) return;
    void run(button, async () => { await deleteAccount(); showPanel(false); }, 'Couldn’t delete your account. Please try again.');
  }
});

panel.addEventListener('keydown', event => {
  if (event.key === 'Enter' && event.target.id === 'account-username') {
    panel.querySelector('[data-action="save-profile"]')?.click();
  }
});

toggle.addEventListener('click', () => showPanel(panel.hidden));
document.addEventListener('click', event => {
  // composedPath, because a click can redraw the panel and detach the element that was clicked.
  const path = event.composedPath();
  if (!panel.hidden && !path.includes(panel) && !path.includes(toggle)) showPanel(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !panel.hidden) {
    showPanel(false);
    toggle.focus();
  }
});

const startHint = readHint();
render(startHint && { username: startHint.username, avatar: startHint.avatar });
loadFirebase().catch(error => {
  console.warn('Moonweave: sign-in is unavailable, so progress is saved on this device only.', error);
  resolveReady();
  render(null);
});
