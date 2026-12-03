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
    get user() { return user && { name: user.displayName, email: user.email }; },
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
    if (next && (first || changed)) switching = moveGuestSaves(next.uid).catch(() => {});
    if (!next && previous) forgetLocal(previous.uid); // Signed out: remove that account's copies here.
    first = false;
    resolveReady();
    rememberHint(next);
    render();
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
  await authApi.deleteUser(auth.currentUser);
  forgetLocal(uid);
}

// ---------- Header button and panel ----------

function showPanel(open) {
  panel.hidden = !open;
  toggle.setAttribute('aria-expanded', String(open));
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
      : error.code === 'auth/unauthorized-domain'
      ? 'Sign-in isn’t set up for this address yet.'
      : error.code === 'auth/network-request-failed' ? 'You seem to be offline. Try again in a moment.' : failure);
  } finally {
    button.disabled = false;
  }
}

function initials(name) {
  return (name || '?').trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();
}

// The button is drawn straight away from what this device remembers (signed in or not, and the
// name and picture to show), then corrected if needed once Firebase confirms who's signed in.
const HINT_KEY = 'moonweave-account-hint';
let shownKey;

function readHint() {
  try {
    const hint = JSON.parse(localStorage.getItem(HINT_KEY));
    return hint && typeof hint === 'object' ? hint : null;
  } catch {
    return null;
  }
}

function rememberHint(signedIn) {
  try {
    if (signedIn) {
      localStorage.setItem(HINT_KEY, JSON.stringify({
        displayName: signedIn.displayName, email: signedIn.email, photoURL: signedIn.photoURL,
      }));
    } else {
      localStorage.removeItem(HINT_KEY);
    }
  } catch {}
}

function render(shown = user) {
  // Nothing visible changed: leave the button alone so the picture doesn't flicker.
  const key = JSON.stringify(shown ? [shown.displayName, shown.email, shown.photoURL] : null);
  if (key === shownKey && !toggle.hidden) return;
  shownKey = key;

  const avatar = toggle.querySelector('.account-avatar');
  const label = toggle.querySelector('.account-label');
  toggle.classList.toggle('is-signed-in', Boolean(shown));
  avatar.replaceChildren();
  if (shown?.photoURL) {
    const photo = document.createElement('img');
    photo.src = shown.photoURL;
    photo.alt = '';
    photo.referrerPolicy = 'no-referrer';
    photo.addEventListener('error', () => { avatar.textContent = initials(shown?.displayName); });
    avatar.append(photo);
  } else if (shown) {
    avatar.textContent = initials(shown.displayName);
  } else {
    avatar.append(personIcon.cloneNode(true));
  }
  label.textContent = shown ? 'Account' : 'Sign in';
  toggle.setAttribute('aria-label', shown ? `Account: ${shown.displayName || shown.email}` : 'Sign in');

  if (shown) {
    panel.innerHTML = `
      <h2></h2>
      <p class="account-email"></p>
      <p>Your game progress is saved to your account, so you can pick it up on any device.</p>
      <p class="account-message" role="alert" hidden></p>
      <button class="account-button" type="button" data-action="sign-out">Sign out</button>
      <div class="account-links">
        <a href="privacy/">Privacy</a>
        <button type="button" data-action="delete">Delete account</button>
      </div>`;
    panel.querySelector('h2').textContent = shown.displayName || 'Signed in';
    // Let a long email wrap before the @ rather than in the middle of a word.
    const email = shown.email || '';
    const at = email.indexOf('@');
    panel.querySelector('.account-email').replaceChildren(
      ...(at > 0 ? [email.slice(0, at), document.createElement('wbr'), email.slice(at)] : [email]));
  } else {
    panel.innerHTML = `
      <h2>Save your progress</h2>
      <p>Sign in to keep your game progress in your account and pick it up on any device. It’s optional — you can always play without an account.</p>
      <p class="account-message" role="alert" hidden></p>
      <button class="account-button google" type="button" data-action="sign-in">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.5 12.3c0-.9-.1-1.5-.2-2.2H12v4.2h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.6Z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24Z"/><path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1Z"/><path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.8 3.6-4.9 6.7-4.9Z"/></svg>
        Continue with Google
      </button>
      <div class="account-links"><a href="privacy/">Privacy</a></div>`;
  }
  toggle.hidden = false;
}

panel.addEventListener('click', async event => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  if (!firebase) {
    button.disabled = true;
    await ready;
    button.disabled = false;
    if (!firebase) return setMessage('Sign-in couldn’t load. Check your connection and reload the page.');
  }
  const action = button.dataset.action;
  if (action === 'sign-in') {
    void run(button, signIn, 'Sign-in didn’t work. Please try again.');
  } else if (action === 'sign-out') {
    void run(button, signOut, 'Couldn’t sign out. Please try again.');
  } else if (action === 'delete') {
    if (!confirm('Delete your Moonweave account and all game progress saved to it? This can’t be undone.')) return;
    void run(button, async () => { await deleteAccount(); showPanel(false); }, 'Couldn’t delete your account. Please try again.');
  }
});

toggle.addEventListener('click', () => showPanel(panel.hidden));
document.addEventListener('click', event => {
  if (!panel.hidden && !panel.contains(event.target) && !toggle.contains(event.target)) showPanel(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !panel.hidden) {
    showPanel(false);
    toggle.focus();
  }
});

render(readHint());
loadFirebase().catch(error => {
  console.warn('Moonweave: sign-in is unavailable, so progress is saved on this device only.', error);
  resolveReady();
  render(null);
});
