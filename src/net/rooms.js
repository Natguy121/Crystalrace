// Online rooms. Signed-in players can create or join a room and then see the
// other players in it walking around the cave, and chat with them. Built on
// Firestore: rooms/{id}, rooms/{id}/players/{uid} (live position) and
// rooms/{id}/chat/{msg}.
import { account } from './account.js';
import { bus } from '../core/events.js';

export const PUBLIC_ID = 'PUBLIC';
const STALE = 25000; // a player who hasn't updated for this long has left
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const rooms = {
  room: null, // { id, name, public }
  players: new Map(), // uid -> data (not including me)
  chat: [],
  unsub: [],
  lastSent: 0,
  lastPos: null,

  get fs() { return account.fb?.fs; },
  get db() { return account.fb?.db; },
  get me() { return account.user; },
  ready() { return !!(account.fb && account.user); },

  async list() {
    const { fs, db } = this;
    const snap = await fs.getDocs(fs.query(fs.collection(db, 'rooms'), fs.orderBy('activeAt', 'desc'), fs.limit(40)));
    const now = Date.now();
    return snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((r) => r.public && now - (r.activeAt || 0) < 10 * 60 * 1000);
  },

  async create(name, isPublic = true) {
    const { fs, db } = this;
    let id = '';
    for (let i = 0; i < 6; i++) id += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    await fs.setDoc(fs.doc(db, 'rooms', id), { name: (name || `${this.me.name}'s server`).slice(0, 30), host: this.me.uid, hostName: this.me.name, public: false, createdAt: Date.now(), activeAt: Date.now(), players: 1 });
    await this.leave(true);
    await this.join(id);
    return id;
  },

  get isPublic() { return this.room?.id === PUBLIC_ID; },

  /** Everyone signed in starts on the shared public server. */
  async joinPublic() {
    if (!this.ready()) return;
    const { fs, db } = this;
    const ref = fs.doc(db, 'rooms', PUBLIC_ID);
    const snap = await fs.getDoc(ref);
    if (!snap.exists()) await fs.setDoc(ref, { name: 'Public server', host: this.me.uid, hostName: 'everyone', public: true, createdAt: Date.now(), activeAt: Date.now() });
    await this.join(PUBLIC_ID);
  },

  /** Leave a private server and go back to the public one. */
  async backToPublic() { await this.leave(true); await this.joinPublic(); },

  async join(code) {
    const id = String(code || '').trim().toUpperCase();
    const { fs, db } = this;
    const snap = await fs.getDoc(fs.doc(db, 'rooms', id));
    if (!snap.exists()) throw new Error('No private server with that code.');
    await this.leave();
    this.room = { id, ...snap.data() };
    this.players.clear();
    this.chat = [];
    this.lastSent = 0;
    const playersCol = fs.collection(db, 'rooms', id, 'players');
    this.unsub.push(fs.onSnapshot(playersCol, (qs) => {
      const now = Date.now();
      this.players.clear();
      qs.forEach((d) => { const p = d.data(); if (d.id !== this.me?.uid && now - (p.t || 0) < STALE) this.players.set(d.id, { uid: d.id, ...p }); });
      bus.emit('rooms:players');
    }));
    const chatQ = fs.query(fs.collection(db, 'rooms', id, 'chat'), fs.orderBy('t', 'desc'), fs.limit(30));
    this.unsub.push(fs.onSnapshot(chatQ, (qs) => {
      this.chat = qs.docs.map((d) => d.data()).reverse();
      bus.emit('rooms:chat');
    }));
    this.say(`${this.me.name} joined`, true).catch(() => {});
    bus.emit('rooms:changed');
  },

  async leave(quiet = false) {
    if (!this.room) return;
    const { fs, db } = this;
    const id = this.room.id;
    if (!quiet) { try { await this.say(`${this.me.name} left`, true); } catch { /* offline */ } }
    this.unsub.forEach((u) => u());
    this.unsub = [];
    try { await fs.deleteDoc(fs.doc(db, 'rooms', id, 'players', this.me.uid)); } catch { /* ignore */ }
    this.room = null;
    this.players.clear();
    this.chat = [];
    bus.emit('rooms:players');
    bus.emit('rooms:changed');
  },

  async say(text, system = false) {
    if (!this.room || !this.ready()) return;
    const t = String(text).trim().slice(0, 140);
    if (!t) return;
    const { fs, db } = this;
    await fs.addDoc(fs.collection(db, 'rooms', this.room.id, 'chat'), { uid: this.me.uid, name: this.me.name, text: t, system, t: Date.now() });
  },

  /** Called every frame with my state; uploads at most ~3 times a second. */
  tick(me) {
    if (!this.room || !this.ready()) return;
    const now = Date.now();
    const moved = !this.lastPos || Math.abs(me.x - this.lastPos.x) + Math.abs(me.z - this.lastPos.z) + Math.abs(me.yaw - this.lastPos.yaw) > 0.05;
    if (now - this.lastSent < (moved ? 500 : 10000)) return;
    this.lastSent = now;
    this.lastPos = { ...me };
    const { fs, db } = this;
    fs.setDoc(fs.doc(db, 'rooms', this.room.id, 'players', this.me.uid), { name: this.me.name, ...me, t: now }).catch(() => {});
    if (!this.lastRoomPing || now - this.lastRoomPing > 60000) {
      this.lastRoomPing = now;
      fs.updateDoc(fs.doc(db, 'rooms', this.room.id), { activeAt: now }).catch(() => {});
    }
  },
};

window.addEventListener('beforeunload', () => { if (rooms.room && rooms.ready()) { const { fs, db } = rooms; fs.deleteDoc(fs.doc(db, 'rooms', rooms.room.id, 'players', rooms.me.uid)).catch(() => {}); } });

// Go online automatically when signed in; drop off when signed out.
bus.on('account', () => {
  if (account.user && !rooms.room && !rooms.joining) {
    rooms.joining = true;
    rooms.joinPublic().catch((e) => console.warn('Could not join the public server', e)).finally(() => { rooms.joining = false; });
  } else if (!account.user && rooms.room) {
    rooms.unsub.forEach((u) => u()); rooms.unsub = []; rooms.room = null; rooms.players.clear(); rooms.chat = [];
    bus.emit('rooms:players'); bus.emit('rooms:changed');
  }
});
