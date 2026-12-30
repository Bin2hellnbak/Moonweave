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
const MERGE_PREFIX = 'merge:';            // moonweave-save:merge:<uid>:<game>, a guest save waiting to be combined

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

// Move saves made as a guest on this device into the account, so no progress is lost.
// If the account has no save for that game yet, the guest save simply becomes the account's.
// If it already has one, neither is thrown away: the guest save is kept aside on this device
// (saves.deviceSave) for the game to combine with the account's, and removed once the game
// saves the result. A game that doesn't combine keeps the account's save.
// Returns how many games' progress was moved.
async function moveGuestSaves(uid) {
  let moved = 0;
  for (const { key, game } of localKeys('guest')) {
    const guest = readLocal('guest', game);
    if (!guest || !GAME_ID.test(game)) continue;
    try {
      const cloud = await readCloud(uid, game);
      if (cloud) {
        writeLocal(MERGE_PREFIX + uid, game, guest.data, guest.updatedAt);
      } else {
        await writeCloud(uid, game, guest.data);
        writeLocal(uid, game, guest.data, guest.updatedAt);
      }
      localStorage.removeItem(key);
      moved++;
    } catch (error) {
      console.warn(`Moonweave: could not move ${game} progress into your account yet.`, error);
    }
  }
  return moved;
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
  if (user) {
    queueCloudSave(game, data);
    // The game has saved its combined progress, so the guest save kept aside is done with.
    try { localStorage.removeItem(LOCAL_PREFIX + MERGE_PREFIX + user.uid + ':' + game); } catch {}
  }
}

// The guest save from this device that's waiting to be combined with the account's, or null.
async function deviceSave(game) {
  checkGame(game);
  await ready;
  await switching;
  return user ? readLocal(MERGE_PREFIX + user.uid, game)?.data ?? null : null;
}

window.Moonweave = {
  ...window.Moonweave,
  saves: { load, save, deviceSave, flush: flushAllCloudSaves },
  account: {
    // Never the Google name or photo: only the username and picture the player chose.
    get user() {
      if (!user) return null;
      const picture = profile?.picture ?? null;
      return { username: profile?.username ?? null, picture, pictureUrl: picture === 'google' ? user.photoURL || null : null };
    },
    onChange(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    // Resolves once it's known whether someone is signed in (or sign-in couldn't load).
    ready,
  },
};

// Upload anything waiting before the page closes or the phone switches apps.
document.addEventListener('visibilitychange', () => { if (document.hidden) void flushAllCloudSaves(); });
window.addEventListener('pagehide', () => void flushAllCloudSaves());

// ---------- Sign in, sign out and delete ----------

// Only Firebase decides who can read a playtest. No private games are in content.js.
const playtestLinks = new Map([['round1', '#playtest'], ['round2', '#playtest-2']]);
const isPlaytestLink = () => [...playtestLinks.values()].includes(location.hash);
// The private player needs Web Crypto. Upgrade only a playtest link or an invited
// account on the home screen. Never interrupt a running game or copy sign-in data.
function needsSecureSite() {
  return location.protocol === 'http:' && location.hostname === 'moonweave.net';
}
function openSecureSite() {
  const target = new URL('https://moonweave.net/?secure=5');
  target.hash = isPlaytestLink() ? location.hash : 'games';
  location.replace(target.href);
}
let session;
// A user can check the current sign-in without disclosing the invite list.
function accessStatus(text, retry = false) {
  document.querySelector('#access-check')?.remove();
  if (!text) return;
  const params = new URL(location.href).searchParams;
  if (!params.has('secure') && !(isPlaytestLink() && params.has('check'))) return;
  const row = document.createElement('p');
  row.id = 'access-check';
  row.setAttribute('role', 'status');
  row.textContent = text + ' ';
  if (retry) {
    const button = document.createElement('button');
    button.className = 'details-button';
    button.textContent = 'Try again';
    button.addEventListener('click', () => refreshAccess(user));
    row.append(button);
  }
  document.querySelector('#game-filters')?.before(row);
}
function refreshAccess(next) {
  session?.abort();
  session = undefined;
  if (!next) {
    accessStatus('Sign in with the account you used for this link.');
    return;
  }
  const parent = session = new AbortController();
  accessStatus('Checking your account…');
  // Each invitation has its own listener, retries and lifetime. A revoked invitation
  // should never remove another card or tear down a different running player.
  for (const [testId, hash] of playtestLinks) {
    const status = (...args) => {
      if (location.hash === hash || (!isPlaytestLink() && testId === 'round1')) accessStatus(...args);
    };
    function connect(attempt = 0) {
      if (parent.signal.aborted || user?.uid !== next.uid) return;
      const controller = new AbortController();
      const stop = () => controller.abort(parent.signal.reason);
      parent.signal.addEventListener('abort', stop, { once: true });
      controller.signal.addEventListener('abort', () => parent.signal.removeEventListener('abort', stop), { once: true });
      startPlaytest(next, controller, testId, hash, status).catch(() => {
        if (controller.signal.aborted) return;
        controller.abort('network');
        if (attempt < 2) {
          setTimeout(() => connect(attempt + 1), 900 * (attempt + 1));
        } else {
          status('Couldn’t check your account. Check your connection and retry.', true);
          window.addEventListener('online', () => connect(), { once: true, signal: parent.signal });
        }
      });
    }
    connect();
  }
}
async function startPlaytest(player, controller, testId, hash, status) {
  const { signal } = controller;
  const uid = player.uid;
  const { api, db } = await getFirestore();
  function check() {
    if (signal.aborted || user?.uid !== uid || firebase.auth.currentUser?.uid !== uid)
      throw new Error('Sign in again to play.');
  }
  check();
  const root = api.doc(db, 'playtests', testId);
  const membership = api.doc(root, 'members', uid);
  const invitation = await api.getDocFromServer(membership);
  check();
  if (!invitation.exists()) {
    status('This link isn’t available for the signed-in account (ID ending in ' + uid.slice(-4) + ').', true);
    return;
  }
  if (needsSecureSite()) {
    const upgrade = async () => {
      if (document.documentElement.dataset.view === 'game' || signal.aborted) return;
      await switching;
      await flushAllCloudSaves();
      if (!signal.aborted && firebase.auth.currentUser?.uid === uid &&
          document.documentElement.dataset.view !== 'game') openSecureSite();
    };
    document.addEventListener('moonweave:viewchange', upgrade, { signal });
    await upgrade();
    return;
  }
  const unsubscribe = api.onSnapshot(membership, snapshot => {
    if (!snapshot.metadata.fromCache && !snapshot.exists()) controller.abort();
  }, () => controller.abort());
  signal.addEventListener('abort', unsubscribe, { once: true });
  const info = await api.getDocFromServer(root);
  check();
  const { game, files, bridge, maps } = JSON.parse(info.data().manifest);
  // Limit concurrent requests and avoid storing private assets in the browser cache.
  const limit = window.matchMedia('(pointer: coarse)').matches ? 2 : 4;
  const problem = (message) => Object.assign(new Error(message), { playerMessage: message });
  let active = 0;
  const queue = [];
  async function chunk(id, cancel) {
    if (active >= limit) await new Promise(resolve => queue.push(resolve));
    active++;
    const abort = new AbortController();
    const stop = () => abort.abort();
    try {
      check();
      if (cancel?.aborted || !/^[a-f0-9]{64}$/.test(id)) throw new Error('Unavailable');
      signal.addEventListener('abort', stop, { once: true });
      cancel?.addEventListener('abort', stop, { once: true });
      if (!globalThis.crypto?.subtle) throw problem('File verification needs a secure browser. Open https://moonweave.net in an up-to-date browser.');
      const url = 'https://firestore.googleapis.com/v1/projects/' + firebaseConfig.projectId
        + '/databases/(default)/documents/playtests/' + testId + '/assets/' + id;
      let bytes;
      try {
        const token = await player.getIdToken();
        check();
        const response = await fetch(url, {
          headers: { Authorization: 'Bearer ' + token }, signal: abort.signal, cache: 'no-store', redirect: 'error'
        });
        if (!response.ok) throw new Error('Game file unavailable');
        const raw = atob((await response.json()).fields.content.bytesValue);
        bytes = new Uint8Array(raw.length);
        for (let i = 0; i < bytes.length; i++) bytes[i] = raw.charCodeAt(i);
      } catch (error) {
        if (abort.signal.aborted) throw error;
        check();
        try {
          const asset = await api.getDocFromServer(api.doc(root, 'assets', id));
          if (!asset.exists()) throw problem('A game file is missing. Please report this to Moonweave.');
          bytes = asset.data().content.toUint8Array();
        } catch (fallback) {
          if (fallback.playerMessage) throw fallback;
          if (['permission-denied','unauthenticated'].includes(fallback.code))
            throw problem('Access to the game files was denied. Sign in again and retry.');
          if (fallback.code === 'resource-exhausted')
            throw problem('The download limit has been reached. Try again later.');
          throw problem('The game files could not be downloaded. Check your connection and retry.');
        }
      }
      check();
      const hash = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes)
        .catch(() => { throw problem('This browser could not verify the game files. Try an updated browser.'); }));
      if (Array.from(hash, n => n.toString(16).padStart(2, '0')).join('') !== id)
        throw problem('A game file failed its integrity check. Try downloading it again.');
      check();
      return bytes;
    } finally {
      signal.removeEventListener('abort', stop);
      cancel?.removeEventListener('abort', stop);
      active--;
      queue.shift()?.();
    }
  }
  async function file(name, cancel) {
    check();
    const pieces = await Promise.all(files[name].map(id => chunk(id, cancel)));
    return pieces.length === 1 ? pieces[0] : new Blob(pieces);
  }
  // A slow image should never block navigation or hide an authorized card.
  game.cover = new URL('assets/avatars/gamepad.webp', document.baseURI).href;
  const cover = file('cover.jpg').catch(async error => {
    check();
    if (!globalThis.crypto?.subtle) throw error;
    await new Promise(resolve => setTimeout(resolve, 1200));
    return file('cover.jpg');
  }).then(bytes => {
    check();
    game.cover = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
    return game.cover;
  }).catch(() => null);
  if (testId === 'round1') {
    const tags = Array.isArray(game.tags) ? game.tags : [game.category];
    game.tags = [
      ...tags.filter(tag => typeof tag === 'string' && !/^(mobile|desktop)$/i.test(tag.trim())),
      'Mobile', 'Desktop'
    ];
  }
  game.url = './' + hash;
  game.webBuild.access = { file, signal, cover };
  const boards = map => {
    check();
    if (!maps.includes(map)) throw new Error('Invalid board');
    return api.collection(root, 'boards', String(1 + maps.indexOf(map)), 'players');
  };
  const hasBoards = testId === 'round1' && bridge && Array.isArray(maps);
  if (hasBoards) window.Moonweave[bridge] = {
    async submit(map, score) {
      if (!Number.isInteger(score) || score <= 0 || score > 2147483647) throw new Error('Invalid score');
      const ref = api.doc(boards(map), uid);
      return api.runTransaction(db, async tx => {
        check();
        const current = await tx.get(ref);
        const profileDoc = await tx.get(api.doc(db, 'users', uid));
        check();
        const username = profileDoc.data()?.username;
        if (!username) throw new Error('Profile unavailable');
        const best = Math.max(score, current.data()?.score || 0);
        if (best !== current.data()?.score || current.data()?.username !== username)
          tx.set(ref, { username, score: best, updatedAt: api.serverTimestamp() });
        return best;
      });
    },
    async read(map) {
      const rows = boards(map);
      const [top, mine] = await Promise.all([
        api.getDocsFromServer(api.query(rows, api.orderBy('score', 'desc'), api.limit(5))),
        api.getDocFromServer(api.doc(rows, uid))
      ]);
      check();
      return { best: mine.data()?.score || 0, rows: top.docs.map(doc => ({
        username: doc.data().username, score: doc.data().score, mine: doc.id === uid
      })) };
    }
  };
  signal.addEventListener('abort', () => {
    if (hasBoards) delete window.Moonweave[bridge];
    URL.revokeObjectURL(game.cover);
  }, { once: true });
  status('');
  document.dispatchEvent(new CustomEvent('moonweave:catalogue', { detail: game }));
}
window.addEventListener('pageshow', event => {
  if (event.persisted && session) location.reload();
});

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
    if (first || changed) refreshAccess(next);
    if (next?.uid !== previous?.uid) {
      profile = null;
      editing = null;
      deleting = false;
      emailMode = 'sign-in';
    }
    if (next && (first || changed)) {
      switching = moveGuestSaves(next.uid).then(moved => {
        if (moved && user?.uid === next.uid) showNotice('Your progress on this device was added to your account.');
      }).catch(() => {});
    }
    if (!next && previous) {
      // Signed out: remove that account's copies here, and any guest saves waiting to be combined.
      forgetLocal(previous.uid);
      forgetLocal(MERGE_PREFIX + previous.uid);
    }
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

async function signInWithEmail(email, password) {
  const { auth, authApi } = firebase;
  await authApi.signInWithEmailAndPassword(auth, email, password);
}

async function createEmailAccount(email, password) {
  const { auth, authApi } = firebase;
  const { user: created } = await authApi.createUserWithEmailAndPassword(auth, email, password);
  await authApi.sendEmailVerification(created).catch(error => console.warn('Moonweave: could not send the confirmation email.', error));
}

async function sendPasswordReset(email) {
  const { auth, authApi } = firebase;
  await authApi.sendPasswordResetEmail(auth, email);
}

function signsInWith(providerId) {
  return Boolean(user?.providerData?.some(provider => provider.providerId === providerId));
}

// Email accounts that haven't clicked the link in their confirmation email yet.
function needsEmailConfirmation() {
  return signsInWith('password') && !user.emailVerified;
}

async function signOut() {
  await flushAllCloudSaves();
  await firebase.authApi.signOut(firebase.auth);
}

async function deleteAccount(password) {
  const { auth, authApi } = firebase;
  const uid = user.uid;
  // Confirm it's really them first (Firebase requires a recent sign-in to delete an account),
  // so nothing is removed if they cancel: with Google, or by typing their password.
  if (signsInWith('google.com')) {
    await authApi.reauthenticateWithPopup(auth.currentUser, new authApi.GoogleAuthProvider());
  } else {
    await authApi.reauthenticateWithCredential(auth.currentUser, authApi.EmailAuthProvider.credential(user.email, password));
  }
  pendingCloud.forEach(pending => clearTimeout(pending.timer));
  pendingCloud.clear();
  const { api, db } = await getFirestore();
  const playtest = api.doc(db, 'playtests', 'round1');
  session?.abort('delete');
  const cleanup = api.writeBatch(db);
  for (let n = 1; n <= 5; n++) cleanup.delete(api.doc(playtest, 'boards', String(n), 'players', uid));
  for (const id of playtestLinks.keys()) cleanup.delete(api.doc(db, 'playtests', id, 'members', uid));
  await cleanup.commit();
  const saves = await api.getDocs(api.collection(db, 'users', uid, 'saves'));
  await Promise.all(saves.docs.map(save => api.deleteDoc(save.ref)));
  await api.deleteDoc(api.doc(db, 'users', uid)); // The username and picture.
  await authApi.deleteUser(auth.currentUser);
  forgetLocal(uid);
}

// ---------- Profiles: username and picture ----------
//
// Everyone gets a random username and picture on first sign-in, which they can change. The Google
// name is never shown. The picture is their Google photo to start with, or one of the preset pictures.
// Stored at users/<uid> as { username, picture } where picture is 'google' or a preset id.

// Preset pictures: an icon on its own colour. Parts drawn with class "cut" show the background
// colour through the icon (like the buttons on the gamepad).
const PICTURES = {
  gamepad: ['#8cbbff', '<path d="M7.2 7.5h9.6a4.7 4.7 0 0 1 4.5 6l-1.1 3.8a2.4 2.4 0 0 1-4 1L14 16h-4l-2.2 2.3a2.4 2.4 0 0 1-4-1l-1.1-3.8a4.7 4.7 0 0 1 4.5-6Z"/><path class="cut" d="M7.4 10.3h1.3v1.4h1.4V13H8.7v1.4H7.4V13H6v-1.3h1.4Z"/><circle class="cut" cx="15.6" cy="11.2" r="1"/><circle class="cut" cx="17.5" cy="13.1" r="1"/>'],
  dice: ['#f39a7b', '<rect x="4.5" y="4.5" width="15" height="15" rx="3.5"/><circle class="cut" cx="9" cy="9" r="1.4"/><circle class="cut" cx="12" cy="12" r="1.4"/><circle class="cut" cx="15" cy="15" r="1.4"/>'],
  trophy: ['#f2c66d', '<path d="M7.5 4.5h9v4a4.5 4.5 0 0 1-3.6 4.4V16h2.6v3.5h-7V16h2.6v-3.1A4.5 4.5 0 0 1 7.5 8.5Z"/><path d="M7.5 6.5H5v1.2a3 3 0 0 0 2.8 3M16.5 6.5H19v1.2a3 3 0 0 1-2.8 3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>'],
  rocket: ['#b49aff', '<path d="M12 3c2.9 1.9 4.3 5 4.3 8.7v3.1l1.9 2.4v2.5l-3.3-1.4H9.1l-3.3 1.4v-2.5l1.9-2.4v-3.1C7.7 8 9.1 4.9 12 3Z"/><circle class="cut" cx="12" cy="9.6" r="1.7"/>'],
  star: ['#6fd3cb', '<path d="m12 3.5 2.5 5.3 5.8.7-4.3 4 1.1 5.8L12 16.5l-5.1 2.8L8 13.5l-4.3-4 5.8-.7Z"/>'],
  moon: ['#9fa8ff', '<path d="M18.2 15.4A7.6 7.6 0 0 1 8.6 5.8a7.6 7.6 0 1 0 9.6 9.6Z"/>'],
  planet: ['#93d6a0', '<circle cx="12" cy="12" r="5"/><path d="M4.2 16.3c1.2 1.4 5.3.6 9.2-1.7s6.5-5.5 6.4-7.3c-.1-.8-1.4-1.1-3.3-.6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>'],
  crown: ['#ffd76a', '<path d="m3.5 8 4.4 3.8L12 5.5l4.1 6.3L20.5 8l-1.8 10H5.3Z"/>'],
  heart: ['#f5868f', '<path d="M12 19.5s-7-4.3-7-9.3A4 4 0 0 1 12 7.6a4 4 0 0 1 7 2.6c0 5-7 9.3-7 9.3Z"/>'],
  bolt: ['#f7b267', '<path d="M13.2 3 6 13.2h5.3L10.6 21l7.4-10.3h-5.4Z"/>'],
  ghost: ['#c9cfdf', '<path d="M12 3.5a6.5 6.5 0 0 1 6.5 6.5v9.5l-2.2-1.6-2.1 1.6-2.2-1.6-2.2 1.6-2.1-1.6-2.2 1.6V10A6.5 6.5 0 0 1 12 3.5Z"/><circle class="cut" cx="9.6" cy="10.5" r="1.2"/><circle class="cut" cx="14.4" cy="10.5" r="1.2"/>'],
  cat: ['#ef9fbe', '<path d="M5.5 4.5 9 8a8.6 8.6 0 0 1 6 0l3.5-3.5v8a6.5 6.5 0 0 1-13 0Z"/><circle class="cut" cx="9.4" cy="12.4" r="1.1"/><circle class="cut" cx="14.6" cy="12.4" r="1.1"/>'],
  gem: ['#7fd8f0', '<path d="M7.5 4.5h9l3.8 4.8L12 19.8 3.7 9.3Z"/>'],
  flame: ['#ff9d6e', '<path d="M12 21a6 6 0 0 1-6-6c0-3.6 3-5.6 3.7-9.3 2.4 1.4 3.8 3.6 3.8 5.6.9-.8 1.4-2 1.4-3.2 1.9 1.7 3.1 4.2 3.1 6.9a6 6 0 0 1-6 6Z"/>'],
};
const PICTURE_NAMES = { google: 'Your Google photo', gamepad: 'Gamepad', dice: 'Dice', trophy: 'Trophy', rocket: 'Rocket', star: 'Star',
  moon: 'Moon', planet: 'Planet', crown: 'Crown', heart: 'Heart', bolt: 'Lightning', ghost: 'Ghost', cat: 'Cat', gem: 'Gem', flame: 'Flame' };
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

// Start with the Google photo if there is one, otherwise a random preset.
function defaultPicture() {
  return user?.photoURL ? 'google' : pick(Object.keys(PICTURES));
}

function randomProfile() {
  return { username: randomUsername(), picture: defaultPicture() };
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

function validPicture(picture) {
  return picture === 'google' || Object.hasOwn(PICTURES, picture);
}

function validProfile(data) {
  return data && typeof data.username === 'string' && USERNAME.test(data.username) && validPicture(data.picture);
}

let profile = null; // The signed-in player's { username, picture }.

async function loadProfile(uid) {
  const { api, db } = await getFirestore();
  const ref = api.doc(db, 'users', uid);
  const snapshot = await api.getDoc(ref);
  const data = snapshot.exists() ? snapshot.data() : null;
  if (validProfile(data)) return { username: data.username, picture: data.picture };
  // New player, or a profile from before preset pictures (keep their username).
  const fresh = { ...randomProfile(), ...(USERNAME.test(data?.username ?? '') && { username: data.username }) };
  await api.setDoc(ref, { ...fresh, updatedAt: api.serverTimestamp() });
  return fresh;
}

async function saveProfile(next) {
  const { api, db } = await getFirestore();
  await api.setDoc(api.doc(db, 'users', user.uid), { ...next, updatedAt: api.serverTimestamp() });
  profile = next;
  rememberHint();
}

function avatarElement(picture, className = 'profile-avatar', photoURL = user?.photoURL) {
  const element = document.createElement('span');
  element.className = className;
  const preset = picture => {
    const [colour, svg] = PICTURES[picture] || PICTURES.moon;
    element.style.setProperty('--avatar', colour);
    const image = document.createElement('img');
    image.alt = '';
    image.src = new URL(`../assets/avatars/${Object.hasOwn(PICTURES, picture) ? picture : 'moon'}.webp`, import.meta.url).href;
    image.addEventListener('error', () => {
      element.classList.remove('is-photo');
      element.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${svg}</svg>`;
    }, { once: true });
    element.classList.add('is-photo');
    element.replaceChildren(image);
  };
  if (picture === 'google' && photoURL) {
    const photo = document.createElement('img');
    photo.src = photoURL;
    photo.alt = '';
    photo.referrerPolicy = 'no-referrer';
    photo.addEventListener('error', () => preset('moon'));
    element.classList.add('is-photo');
    element.append(photo);
  } else {
    preset(picture === 'google' ? 'moon' : picture);
  }
  return element;
}

// ---------- Header button and panel ----------
//
// The button is drawn straight away from what this device remembers (signed in or not, and the
// username and picture), then corrected if needed once Firebase confirms who's signed in.

const HINT_KEY = 'moonweave-account-hint';
let shownKey;
let editing = null; // While editing: { username, picture } being chosen.
let emailMode = 'sign-in'; // Signed out: 'sign-in', 'create' or 'reset'.
let formEmail = '';        // Kept when switching between those forms.
let deleting = false;      // Email accounts: asking for the password before deleting.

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
    if (user && profile) localStorage.setItem(HINT_KEY, JSON.stringify({ uid: user.uid, ...profile, photoURL: user.photoURL || null }));
    else if (!user) localStorage.removeItem(HINT_KEY);
  } catch {}
}

function showPanel(open) {
  panel.hidden = !open;
  toggle.setAttribute('aria-expanded', String(open));
  if (!open && notice) {
    notice = '';
    setMessage('');
  }
  if (!open && (editing || deleting)) {
    editing = null;
    deleting = false;
    renderPanel();
  }
}

// A message for the signed-in account menu that stays until the menu is closed.
let notice = '';

function showNotice(text) {
  notice = text;
  if (user && !editing && !deleting) setMessage(text);
}

function setMessage(text) {
  const message = panel.querySelector('.account-message');
  if (message) {
    message.textContent = text;
    message.hidden = !text;
  }
}

const ERROR_MESSAGES = {
  'auth/popup-blocked': 'Your browser blocked the sign-in window. Allow pop-ups and try again.',
  'auth/unauthorized-domain': 'Sign-in isn’t set up for this address yet.',
  'auth/network-request-failed': 'You seem to be offline. Try again in a moment.',
  'unavailable': 'You seem to be offline. Try again in a moment.',
  'auth/invalid-email': 'That email address doesn’t look right.',
  'auth/missing-email': 'Enter your email address.',
  'auth/missing-password': 'Enter your password.',
  'auth/invalid-credential': 'Email or password is incorrect. If you usually sign in with Google, use Continue with Google.',
  'auth/wrong-password': 'That password is incorrect.',
  'auth/user-not-found': 'Email or password is incorrect.',
  'auth/email-already-in-use': 'There’s already an account with this email. Sign in instead, or use Continue with Google if that’s how you joined.',
  'auth/weak-password': 'Choose a longer password (at least 8 characters).',
  'auth/too-many-requests': 'Too many attempts. Wait a few minutes and try again.',
  'auth/user-disabled': 'This account has been disabled.',
  'auth/operation-not-allowed': 'Email sign-in isn’t switched on yet.',
  // Their Google account's email (not a Gmail address) already has an email and password account here.
  'auth/account-exists-with-different-credential': 'You already have an account with this email. Sign in with your email and password below.',
};

async function run(button, action, failure) {
  button.disabled = true;
  setMessage('');
  try {
    await action();
  } catch (error) {
    if (error.code === 'auth/popup-closed-by-user' || error.code === 'auth/cancelled-popup-request') return;
    console.error(error);
    setMessage(ERROR_MESSAGES[error.code] || failure);
  } finally {
    if (button.isConnected) button.disabled = false;
  }
}

// What the header shows: the profile, or while it's loading, what this device remembers.
function shownProfile() {
  if (!user) return null;
  if (profile) return profile;
  const hint = readHint();
  return hint?.uid === user.uid ? hint : { username: '', picture: null };
}

function render(shown = shownProfile()) {
  const key = JSON.stringify(shown ? [shown.username, shown.picture, shown.photoURL ?? user?.photoURL] : null);
  if (key !== shownKey || toggle.hidden) {
    shownKey = key;
    const label = toggle.querySelector('.account-label');
    toggle.classList.toggle('is-signed-in', Boolean(shown));
    const avatar = toggle.querySelector('.account-avatar');
    avatar.replaceChildren(shown ? avatarElement(shown.picture, undefined, shown.photoURL ?? user?.photoURL) : personIcon.cloneNode(true));
    label.textContent = shown ? (shown.username || 'Account') : 'Sign in';
    toggle.setAttribute('aria-label', shown ? `Account${shown.username ? ': ' + shown.username : ''}` : 'Sign in');
    toggle.hidden = false;
  }
  if (!editing && !deleting) renderPanel(shown);
}

const GOOGLE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.5 12.3c0-.9-.1-1.5-.2-2.2H12v4.2h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.6Z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24Z"/><path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1Z"/><path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.8 3.6-4.9 6.7-4.9Z"/></svg>';
const DICE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3.5"/><circle cx="9" cy="9" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="15" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="9" r="1.2" fill="currentColor" stroke="none"/><circle cx="9" cy="15" r="1.2" fill="currentColor" stroke="none"/></svg>';

function renderPanel(shown = shownProfile()) {
  if (editing) return renderEditor();
  if (!shown) return renderSignedOut();
  if (deleting) return renderDeleteConfirm();
  panel.innerHTML = `
    <div class="account-profile">
      <div class="account-who"><h2></h2><p class="account-email"></p></div>
    </div>
    <button class="account-button" type="button" data-action="edit"${profile ? '' : ' disabled'}>Edit username and picture</button>
    <div class="account-notice" hidden>
      <p>Please confirm your email address. We sent you a link — check your spam folder if it’s not there.</p>
      <button type="button" data-action="resend">Send it again</button>
    </div>
    <p class="account-message" role="alert" hidden></p>
    <button class="account-button" type="button" data-action="sign-out">Sign out</button>
    <div class="account-links">
      <a href="privacy/">Privacy</a>
      <button type="button" data-action="delete">Delete account</button>
    </div>`;
  panel.querySelector('.account-profile').prepend(avatarElement(shown.picture, 'profile-avatar large', shown.photoURL ?? user?.photoURL));
  panel.querySelector('h2').textContent = shown.username || 'Loading…';
  panel.querySelector('.account-notice').hidden = !needsEmailConfirmation();
  if (notice) setMessage(notice);
  // Let a long email wrap before the @ rather than in the middle of a word.
  const email = user?.email || '';
  const at = email.indexOf('@');
  panel.querySelector('.account-email').replaceChildren(
    ...(at > 0 ? [email.slice(0, at), document.createElement('wbr'), email.slice(at)] : [email]));
}

const EMAIL_FORMS = {
  'sign-in': { title: 'Login', button: 'Sign in', password: 'current-password' },
  create: { title: 'Create an account', button: 'Create account', password: 'new-password' },
  reset: { title: 'Reset your password', button: 'Send reset link' },
};

function renderSignedOut() {
  const form = EMAIL_FORMS[emailMode];
  panel.innerHTML = `
    <h2>${form.title}</h2>
    ${emailMode === 'reset' ? '<p>Enter your account’s email and we’ll send you a link to choose a new password.</p>' : ''}
    <p class="account-message" role="alert" hidden></p>
    ${emailMode === 'reset' ? '' : `
    <button class="account-button google" type="button" data-action="sign-in">${GOOGLE_ICON}Continue with Google</button>
    <div class="account-divider"><span>or use your email</span></div>`}
    <form class="email-form" data-form="${emailMode}" novalidate>
      <label class="field-label" for="account-email-input">Email</label>
      <input id="account-email-input" name="email" type="email" autocomplete="email" autocapitalize="off" spellcheck="false" required>
      ${form.password ? `
      <label class="field-label" for="account-password-input">Password</label>
      <input id="account-password-input" name="password" type="password" autocomplete="${form.password}" required>
      ${emailMode === 'create' ? '<p class="field-help">At least 8 characters.</p>' : ''}` : ''}
      <button class="account-button primary" type="submit">${form.button}</button>
    </form>
    <div class="account-links email-links">
      ${emailMode === 'sign-in'
        ? '<button type="button" data-action="mode-reset">Forgot password?</button><button type="button" data-action="mode-create">Create an account</button>'
        : emailMode === 'create'
          ? '<button type="button" data-action="mode-sign-in">Already have an account? Sign in</button>'
          : '<button type="button" data-action="mode-sign-in">Back to sign in</button>'}
    </div>
    <div class="account-links"><a href="privacy/">Privacy</a></div>`;
  panel.querySelector('#account-email-input').value = formEmail;
}

function renderDeleteConfirm() {
  panel.innerHTML = `
    <h2>Delete your account?</h2>
    <p>This removes your account and all game progress saved to it. It can’t be undone.</p>
    <form class="email-form" data-form="delete" novalidate>
      <label class="field-label" for="account-password-input">Enter your password to confirm</label>
      <input id="account-password-input" name="password" type="password" autocomplete="current-password" required>
      <p class="account-message" role="alert" hidden></p>
      <div class="edit-actions">
        <button class="account-button" type="button" data-action="cancel-delete">Cancel</button>
        <button class="account-button danger" type="submit">Delete</button>
      </div>
    </form>`;
  panel.querySelector('#account-password-input').focus();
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
    <fieldset class="avatar-choices"><legend>Picture</legend><div class="picture-grid"></div></fieldset>
    <p class="account-message" role="alert" hidden></p>
    <div class="edit-actions">
      <button class="account-button" type="button" data-action="cancel">Cancel</button>
      <button class="account-button primary" type="button" data-action="save-profile">Save</button>
    </div>`;
  panel.querySelector('.account-profile').prepend(avatarElement(editing.picture, 'profile-avatar large'));
  const input = panel.querySelector('#account-username');
  input.value = editing.username;
  input.addEventListener('input', () => {
    editing.username = input.value.trim();
    setMessage('');
  });
  const grid = panel.querySelector('.picture-grid');
  const choices = [...(user?.photoURL ? ['google'] : []), ...Object.keys(PICTURES)];
  for (const picture of choices) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'picture-choice';
    button.dataset.picture = picture;
    button.setAttribute('aria-label', PICTURE_NAMES[picture]);
    button.title = PICTURE_NAMES[picture];
    button.setAttribute('aria-pressed', String(picture === editing.picture));
    button.append(avatarElement(picture));
    grid.append(button);
  }
}

function updateEditorPreview() {
  panel.querySelector('.account-profile .profile-avatar')?.replaceWith(avatarElement(editing.picture, 'profile-avatar large'));
  panel.querySelectorAll('[data-picture]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.picture === editing.picture)));
}

panel.addEventListener('click', async event => {
  const choice = event.target.closest('[data-picture]');
  if (choice && editing) {
    editing.picture = choice.dataset.picture;
    return updateEditorPreview();
  }
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const action = button.dataset.action;

  if (action === 'edit' && profile) {
    editing = { username: profile.username, picture: profile.picture };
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
  if (action.startsWith('mode-')) {
    formEmail = panel.querySelector('#account-email-input')?.value.trim() ?? formEmail;
    emailMode = action.slice(5);
    renderPanel();
    return panel.querySelector('#account-email-input').focus();
  }
  if (action === 'cancel-delete') {
    deleting = false;
    return renderPanel();
  }
  if (action === 'save-profile') {
    const problem = usernameProblem(editing.username);
    if (problem) {
      setMessage(problem);
      return panel.querySelector('#account-username').focus();
    }
    const next = { username: editing.username, picture: editing.picture };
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
    if (!signsInWith('google.com')) {
      deleting = true; // Ask for their password instead of a Google pop-up.
      return renderPanel();
    }
    if (!confirm('Delete your Moonweave account and all game progress saved to it? This can’t be undone.')) return;
    void run(button, async () => { await deleteAccount(); showPanel(false); }, 'Couldn’t delete your account. Please try again.');
  } else if (action === 'resend') {
    void run(button, async () => {
      await firebase.authApi.sendEmailVerification(firebase.auth.currentUser);
      setMessage('Sent! Check your inbox.');
    }, 'Couldn’t send the email. Please try again later.');
  }
});

// The email forms: sign in, create an account, reset a password, and confirm a delete.
panel.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target;
  const button = form.querySelector('[type="submit"]');
  const email = form.elements.email?.value.trim() ?? '';
  const password = form.elements.password?.value ?? '';
  const kind = form.dataset.form;
  if (kind !== 'delete') {
    formEmail = email;
    if (!email) return setMessage('Enter your email address.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return setMessage('That email address doesn’t look right.');
  }
  if (kind !== 'reset' && !password) return setMessage('Enter your password.');
  if (kind === 'create' && password.length < 8) return setMessage('Choose a password with at least 8 characters.');

  if (!firebase) {
    button.disabled = true;
    await ready;
    if (button.isConnected) button.disabled = false;
    if (!firebase) return setMessage('Sign-in couldn’t load. Check your connection and reload the page.');
  }
  if (kind === 'sign-in') {
    void run(button, () => signInWithEmail(email, password), 'Sign-in didn’t work. Please try again.');
  } else if (kind === 'create') {
    void run(button, () => createEmailAccount(email, password), 'Couldn’t create your account. Please try again.');
  } else if (kind === 'reset') {
    void run(button, async () => {
      await sendPasswordReset(email);
      emailMode = 'sign-in';
      renderPanel();
      setMessage(`If there’s an account for ${email}, we’ve sent a link to reset its password. Check your spam folder too.`);
    }, 'Couldn’t send the reset email. Please try again.');
  } else if (kind === 'delete') {
    void run(button, async () => {
      try {
        await deleteAccount(password);
      } catch (error) {
        // Here they're already signed in, so a rejected password just means it was mistyped.
        if (error.code === 'auth/invalid-credential') throw Object.assign(new Error(error.message), { code: 'auth/wrong-password' });
        throw error;
      }
      deleting = false;
      showPanel(false);
    }, 'Couldn’t delete your account. Please try again.');
  }
});

// When someone comes back after clicking the link in their confirmation email, notice it.
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !user || !needsEmailConfirmation()) return;
  user.reload().then(() => { if (!editing && !deleting) renderPanel(); }).catch(() => {});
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
render(startHint && { username: startHint.username, picture: startHint.picture, photoURL: startHint.photoURL });
if (needsSecureSite() && isPlaytestLink()) openSecureSite();
else loadFirebase().catch(error => {
  console.warn('Moonweave: sign-in is unavailable, so progress is saved on this device only.', error);
  resolveReady();
  accessStatus('Sign-in couldn’t load. Check your connection and reload the page.');
  render(null);
});
