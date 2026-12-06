// Player accounts with Firebase Auth (email + password) and cloud saves in
// Firestore at players/{uid}. Firebase loads from Google's CDN only when a
// config is set, so the game stays small and works offline without it.
import { firebaseConfig } from './firebase-config.js';
import { state, saveGame, purgeNewOres, COIN_CAP } from '../core/save.js';
import { bus } from '../core/events.js';

const V = '11.0.2';
const CDN = `https://www.gstatic.com/firebasejs/${V}`;

export const account = {
  enabled: !!firebaseConfig,
  ready: false,
  user: null, // { uid, email, name }
  error: null,
  fb: null,

  async init() {
    if (!this.enabled) return;
    // Don't leave the form saying "Connecting…" forever on a bad connection.
    setTimeout(() => { if (!this.ready) { this.error = 'Couldn\u2019t reach the account server. Your progress still saves on this device.'; this.ready = true; bus.emit('account'); } }, 12000);
    try {
      const [app, auth, fs] = await Promise.all([
        import(/* @vite-ignore */ `${CDN}/firebase-app.js`),
        import(/* @vite-ignore */ `${CDN}/firebase-auth.js`),
        import(/* @vite-ignore */ `${CDN}/firebase-firestore.js`),
      ]);
      const a = app.initializeApp(firebaseConfig);
      this.fb = { auth, fs, A: auth.getAuth(a), db: fs.getFirestore(a) };
      auth.onAuthStateChanged(this.fb.A, (u) => this.onUser(u));
    } catch (e) {
      this.error = 'Accounts are unavailable right now.';
      console.warn(e);
      this.ready = true;
      bus.emit('account');
    }
  },

  async onUser(u) {
    this.error = null;
    this.user = u ? { uid: u.uid, email: u.email, name: u.displayName || (u.email || '').split('@')[0] } : null;
    if (u) {
      try { await this.pull(); } catch (e) { console.warn('Cloud load failed', e); }
    }
    this.ready = true;
    bus.emit('account');
  },

  ref() { return this.fb.fs.doc(this.fb.db, 'players', this.user.uid); },

  /** On sign-in: take the newer of the cloud save and this browser's save. */
  async pull() {
    const snap = await this.fb.fs.getDoc(this.ref());
    const cloud = snap.exists() ? snap.data() : null;
    // Take the cloud save if it is newer, or if it has more progress than this
    // browser (a fresh browser must never overwrite a real account).
    const cloudLife = Math.min(cloud?.lifetimeCoins || 0, COIN_CAP); // matches the one-time coin cap
    const cloudAhead = cloud && cloud.save && (cloudLife > (state.lifetimeCoins || 0) || (cloud.savedAt || 0) > (state.savedAt || 0));
    if (cloud && cloud.save && !cloudAhead) {
      // About to replace the cloud save: keep the old one as a backup first.
      try { await this.fb.fs.setDoc(this.ref(), { backupSave: cloud.save, backupAt: cloud.savedAt || 0 }, { merge: true }); } catch (e) { console.warn(e); }
    }
    if (cloudAhead) {
      const data = JSON.parse(cloud.save);
      Object.assign(state, data, { settings: state.settings });
      state.purgedNewOres = !!data.purgedNewOres;
      state.purged50 = !!data.purged50;
      state.purgedGear = !!data.purgedGear;
      purgeNewOres();
      saveGame(true);
      bus.emit('account:loaded');
      location.reload(); // rebuild the world from the loaded save
    } else {
      await this.push(true);
    }
  },

  /** Upload the save (throttled unless forced). */
  async push(force = false) {
    if (!this.user || !this.fb) return;
    const now = Date.now();
    if (!force && now - (this.lastPush || 0) < 15000) { this.pending = true; return; }
    this.lastPush = now;
    this.pending = false;
    const { settings, ...rest } = state;
    try {
      await this.fb.fs.setDoc(this.ref(), {
        name: this.user.name,
        coins: state.coins,
        lifetimeCoins: state.lifetimeCoins,
        racesWon: state.racesWon || 0,
        savedAt: state.savedAt || now,
        save: JSON.stringify(rest),
      }, { merge: true });
      await this.fb.fs.setDoc(this.fb.fs.doc(this.fb.db, 'leaderboard', this.user.uid), {
        name: this.user.name,
        coins: state.coins,
        lifetimeCoins: state.lifetimeCoins,
        racesWon: state.racesWon || 0,
        updatedAt: now,
      });
    } catch (e) { console.warn('Cloud save failed', e); }
  },

  /** Top players by a field (lifetimeCoins, coins or racesWon). */
  async leaderboard(field = 'lifetimeCoins', n = 25) {
    if (!this.fb) throw new Error('offline');
    const { fs, db } = this.fb;
    const snap = await fs.getDocs(fs.query(fs.collection(db, 'leaderboard'), fs.orderBy(field, 'desc'), fs.limit(n)));
    return snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
  },

  // Players join with a username and password. Firebase Auth needs an email,
  // so each username maps to a private placeholder address no one receives mail at.
  async signUp(username, password) {
    const name = checkName(username);
    const { auth, A } = this.fb;
    const cred = await auth.createUserWithEmailAndPassword(A, nameToEmail(name), password);
    await auth.updateProfile(cred.user, { displayName: name });
    if (this.user) this.user.name = name;
    await this.push(true);
    bus.emit('account');
  },
  async signIn(username, password) { await this.fb.auth.signInWithEmailAndPassword(this.fb.A, nameToEmail(checkName(username)), password); },
  async signOut() { await this.push(true); await this.fb.auth.signOut(this.fb.A); },
};

// Cloud saves follow local saves.
bus.on('saved', () => account.push());
setInterval(() => { if (account.pending) account.push(); }, 5000);

const DOMAIN = 'players.crystalrace.game';
const nameToEmail = (name) => `${name.toLowerCase()}@${DOMAIN}`;
function checkName(raw) {
  const name = (raw || '').trim();
  if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) throw { code: 'app/bad-username' };
  return name;
}

/** Friendly text for Firebase auth errors. */
export function authMessage(e) {
  const c = (e && e.code) || '';
  return ({
    'auth/invalid-email': 'That email address doesn’t look right.',
    'auth/missing-password': 'Enter a password.',
    'auth/weak-password': 'Use a password of at least 6 characters.',
    'auth/email-already-in-use': 'That username is taken. Pick another, or sign in.',
    'auth/invalid-credential': 'Wrong username or password.',
    'auth/user-not-found': 'No player with that username.',
    'auth/wrong-password': 'Wrong username or password.',
    'auth/too-many-requests': 'Too many tries. Wait a minute and try again.',
    'auth/network-request-failed': 'No connection. Check your internet and try again.',
  })[c] || (e && e.message) || 'Something went wrong.';
}
