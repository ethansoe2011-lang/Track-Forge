
/* The library for the connections is fetched when somebody opens the party screen. */
let Peer = null;
export const loadPeer = async () => {
  try {
    Peer ||= (await import('peerjs')).default;
  } catch {
    throw new Error('Could not load the party connection. Reload the page and try again.');
  }
};

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PEER_PREFIX = 'trackforge-party-';
const ACCOUNT_KEY = 'apex-accounts';
const SESSION_KEY = 'apex-session';

// STUN finds a direct path between players. TURN relays the traffic when a
// direct path is blocked (for example, Windows firewall or two players on
// different networks). PeerJS no longer offers a public TURN relay, so the
// relay comes from ExpressTURN (free account). Set VITE_TURN_USERNAME and
// VITE_TURN_PASSWORD at build time to turn it on.
const TURN_USERNAME = import.meta.env.VITE_TURN_USERNAME || '';
const TURN_PASSWORD = import.meta.env.VITE_TURN_PASSWORD || '';

function buildIceServers() {
  const servers = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ];
  if (TURN_USERNAME && TURN_PASSWORD) {
    servers.push({
      urls: [
        'turn:free.expressturn.com:3478?transport=udp',
        'turn:free.expressturn.com:3478?transport=tcp',
      ],
      username: TURN_USERNAME,
      credential: TURN_PASSWORD,
    });
  }
  return servers;
}

const ICE = { iceServers: buildIceServers() };

const read = (key, fallback) => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
};

const write = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* noop */ }
};

async function hashPassword(text) {
  const bytes = new TextEncoder().encode(`apex-drive::${text}`);
  if (globalThis.crypto && crypto.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  let h = 2166136261;
  for (const b of bytes) {
    h ^= b;
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

function randomId(prefix) {
  const bytes = new Uint8Array(8);
  if (globalThis.crypto && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < 8; i++) bytes[i] = Math.floor(Math.random() * 256);
  return prefix + Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function newPartyCode() {
  const bytes = new Uint8Array(5);
  if (globalThis.crypto && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < 5; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes).map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

function cleanCode(code) {
  return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
}

/* Local driver profiles + online co-op parties.

   Profiles are stored on this device with a hashed password. Parties use a
   WebRTC mesh through PeerJS: the host is the hub and guests join with a
   five-letter party code. No game server is needed. */
export class PartyManager {
  constructor(handlers = {}) {
    this.handlers = handlers;
    this.paint = '#ff5a1f';
    this.session = null;
    this.party = null;
    this._clocks = []; // answers to _askClock: { trip, offset }
    this._clockTimer = 0;
    this._leaving = false;
  }

  /* ── Accounts ─────────────────────────────────────────── */

  restoreSession() {
    const session = read(SESSION_KEY, null);
    const accounts = read(ACCOUNT_KEY, []);
    if (!session || !accounts.some((a) => a.id === session.id)) {
      this.session = null;
      return null;
    }
    this.session = { id: session.id, name: session.name, email: session.email };
    this.paint = session.paint || '#ff5a1f';
    return this.session;
  }

  async signUp({ name, email, password }) {
    name = String(name || '').trim().slice(0, 16);
    email = String(email || '').trim().toLowerCase();
    password = String(password || '');
    if (name.length < 2) throw new Error('Enter a driver name with at least 2 letters.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid email address.');
    if (password.length < 4) throw new Error('Use a password with at least 4 characters.');
    const accounts = read(ACCOUNT_KEY, []);
    if (accounts.some((a) => a.email === email)) throw new Error('That email already has a profile. Log in instead.');
    const account = {
      id: randomId('driver-'),
      name,
      email,
      pass: await hashPassword(password),
    };
    accounts.push(account);
    write(ACCOUNT_KEY, accounts);
    this._setSession(account);
    return this.session;
  }

  async login({ email, password }) {
    email = String(email || '').trim().toLowerCase();
    password = String(password || '');
    const accounts = read(ACCOUNT_KEY, []);
    const account = accounts.find((a) => a.email === email);
    if (!account) throw new Error('No profile found for that email. Create a profile first.');
    const hash = await hashPassword(password);
    if (hash !== account.pass) throw new Error('That password is not correct.');
    this._setSession(account);
    return this.session;
  }

  logout() {
    if (this.party) this.leaveParty();
    this.session = null;
    try { localStorage.removeItem(SESSION_KEY); } catch { /* noop */ }
    this.handlers.onAuth?.(null);
  }

  _setSession(account) {
    this.session = { id: account.id, name: account.name, email: account.email };
    this.paint = account.paint || '#ff5a1f';
    write(SESSION_KEY, { ...this.session, paint: this.paint });
    this.handlers.onAuth?.(this.session);
  }

  /* ── Party helpers ────────────────────────────────────── */

  /* Somebody made a profile on this device before. */
  hasProfile() {
    return read(ACCOUNT_KEY, []).length > 0;
  }

  inParty() {
    return !!this.party;
  }

  isHost() {
    return !!this.party && this.party.isHost;
  }

  get selfId() {
    return this.session ? this.session.id : null;
  }

  getPartyInfo() {
    if (!this.party) return null;
    return {
      code: this.party.code,
      isHost: this.party.isHost,
      count: this.party.members.size,
      selfId: this.selfId,
      members: [...this.party.members.values()],
    };
  }

  _selfMember(host) {
    return {
      id: this.selfId,
      name: this.session.name,
      paint: this.paint,
      host,
    };
  }

  _membersArray() {
    return this.party ? [...this.party.members.values()] : [];
  }

  _emitMembers() {
    const list = this._membersArray();
    this.handlers.onMembers?.(list);
    this.handlers.onParty?.(this.getPartyInfo());
  }

  _broadcast(msg, except = null) {
    if (!this.party) return;
    for (const conn of this.party.conns.keys()) {
      if (conn !== except && conn.open) {
        try { conn.send(msg); } catch { /* noop */ }
      }
    }
  }

  _friendlyError(err) {
    const type = err && err.type;
    if (type === 'unavailable-id') return 'That party code is busy. Try again.';
    if (type === 'peer-unavailable') return 'Party not found. Check the code and try again.';
    if (type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'socket-closed') {
      return 'Cannot reach the party service. Check your internet connection.';
    }
    if (type === 'browser-incompatible') return 'This browser cannot run online parties.';
    if (type === 'webrtc') return 'The connection between players failed. Try again.';
    return (err && err.message) ? `Party error: ${err.message}` : 'Party connection error.';
  }

  _resetParty() {
    const p = this.party;
    this.party = null;
    if (p) {
      try { p.peer?.destroy(); } catch { /* noop */ }
      try { p.hostConn?.close(); } catch { /* noop */ }
      for (const conn of p.conns.keys()) {
        try { conn.close(); } catch { /* noop */ }
      }
    }
    clearInterval(this._clockTimer);
    this._clocks = [];
    this.handlers.onMembers?.([]);
    this.handlers.onParty?.(null);
  }

  /* One clock for the whole party, in ms: the host's. A guest asks for it again and again and
     believes the fastest answer. null while it is not known. */
  clock() {
    if (!this.party) return null;
    if (this.party.isHost) return performance.now();
    if (!this._clocks.length) return null;
    return performance.now() + this._clocks.reduce((a, b) => (b.trip < a.trip ? b : a)).offset;
  }

  _askClock() {
    const conn = this.party?.hostConn;
    if (!conn?.open) return;
    try { conn.send({ type: 'clock', sent: performance.now() }); } catch { /* noop */ }
  }

  _startClock() {
    clearInterval(this._clockTimer);
    this._clocks = [];
    this._askClock();
    this._clockTimer = setInterval(() => this._askClock(), 1500);
  }

  leaveParty() {
    if (!this.party) return;
    this._leaving = true;
    const p = this.party;
    if (p.isHost) {
      this._broadcast({ type: 'closed' });
    } else if (p.hostConn?.open) {
      try { p.hostConn.send({ type: 'bye' }); } catch { /* noop */ }
    }
    this._resetParty();
    this._leaving = false;
  }

  /* ── Host ─────────────────────────────────────────────── */

  async createParty() {
    if (!this.session) throw new Error('Log in first.');
    await loadPeer();
    this.leaveParty();
    const code = newPartyCode();
    const peerId = `${PEER_PREFIX}${code}-host`;
    const peer = new Peer(peerId, { debug: 0, config: ICE });
    this.party = {
      code,
      isHost: true,
      peer,
      conns: new Map(), // conn -> member id
      hostConn: null,
      members: new Map([[this.selfId, this._selfMember(true)]]),
    };

    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        this.leaveParty();
        reject(new Error('The party service timed out. Check your internet connection.'));
      }, 10000);

      peer.on('open', () => {
        if (settled || !this.party) return;
        settled = true;
        clearTimeout(timer);
        this._emitMembers();
        resolve(code);
      });
      peer.on('error', (err) => {
        const msg = this._friendlyError(err);
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          this.leaveParty();
          reject(new Error(msg));
        } else {
          this.handlers.onError?.(msg);
        }
      });
      peer.on('connection', (conn) => this._acceptGuest(conn));
      peer.on('disconnected', () => {
        if (this.party && this.party.peer === peer && !peer.destroyed) {
          try { peer.reconnect(); } catch { /* noop */ }
        }
      });
    });
  }

  _acceptGuest(conn) {
    if (!this.party || !this.party.isHost) {
      try { conn.close(); } catch { /* noop */ }
      return;
    }
    // peer ids are random; the guest id arrives in the hello message
    conn.on('data', (msg) => this._onGuestMessage(conn, msg));
    conn.on('close', () => this._dropGuest(conn));
    conn.on('error', () => this._dropGuest(conn));
  }

  _onGuestMessage(conn, msg) {
    const p = this.party;
    if (!p || !p.isHost || !msg || typeof msg !== 'object') return;
    if (msg.type === 'hello' && msg.profile) {
      const id = String(msg.profile.id || '');
      if (!id || id === this.selfId) return;
      const member = {
        id,
        name: String(msg.profile.name || 'Driver').slice(0, 16),
        paint: typeof msg.profile.paint === 'string' ? msg.profile.paint : '#e9e6df',
        host: false,
      };
      // drop an older connection from the same driver, if one is still open
      for (const [c, mid] of [...p.conns.entries()]) {
        if (mid === id && c !== conn) {
          p.conns.delete(c);
          try { c.close(); } catch { /* noop */ }
        }
      }
      p.conns.set(conn, id);
      p.members.set(id, member);
      try { conn.send({ type: 'welcome', members: this._membersArray() }); } catch { /* noop */ }
      this._broadcast({ type: 'members', members: this._membersArray() }, conn);
      this._emitMembers();
      return;
    }
    if (!p.conns.has(conn)) return;
    if (msg.type === 'profile') {
      const id = p.conns.get(conn);
      const member = p.members.get(id);
      if (!member) return;
      if (typeof msg.name === 'string' && msg.name.trim()) member.name = msg.name.trim().slice(0, 16);
      if (typeof msg.paint === 'string') member.paint = msg.paint;
      this._broadcast({ type: 'members', members: this._membersArray() });
      this._emitMembers();
    } else if (msg.type === 'state' && msg.state) {
      this.handlers.onState?.(msg.state);
      this._broadcast({ type: 'state', state: msg.state }, conn);
    } else if (msg.type === 'clock') {
      try { conn.send({ type: 'clock', sent: msg.sent, host: performance.now() }); } catch { /* noop */ }
    } else if (msg.type === 'bye') {
      this._dropGuest(conn);
    }
  }

  _dropGuest(conn) {
    const p = this.party;
    if (!p || !p.isHost || !p.conns.has(conn)) return;
    const id = p.conns.get(conn);
    p.conns.delete(conn);
    p.members.delete(id);
    this._broadcast({ type: 'members', members: this._membersArray() });
    this._emitMembers();
  }

  /* ── Guest ────────────────────────────────────────────── */

  async joinParty(rawCode) {
    if (!this.session) throw new Error('Log in first.');
    const code = cleanCode(rawCode);
    if (code.length !== 5) throw new Error('Enter the 5-letter party code.');
    await loadPeer();
    this.leaveParty();

    const peer = new Peer(undefined, { debug: 0, config: ICE });
    this.party = {
      code,
      isHost: false,
      peer,
      conns: new Map(),
      hostConn: null,
      members: new Map([[this.selfId, this._selfMember(false)]]),
    };

    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = (message) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this._resetParty();
        reject(new Error(message));
      };
      // through the relay a slow connection needs much longer than a direct one
      const timer = setTimeout(() => fail('The party did not answer. Check the code and your connection.'), 30000);

      peer.on('open', () => {
        if (!this.party || this.party.peer !== peer) return;
        const conn = peer.connect(`${PEER_PREFIX}${code}-host`, {
          reliable: true,
          metadata: { name: this.session.name },
        });
        this.party.hostConn = conn;

        conn.on('open', () => {
          try {
            conn.send({
              type: 'hello',
              profile: { id: this.selfId, name: this.session.name, paint: this.paint },
            });
          } catch { /* noop */ }
        });
        conn.on('data', (msg) => this._onHostMessage(msg, resolve, () => settled, () => { settled = true; clearTimeout(timer); }));
        conn.on('close', () => {
          if (this._leaving || settled) return;
          if (this.party) {
            this._resetParty();
            this.handlers.onError?.('The host closed the party.');
          }
        });
        conn.on('error', () => {
          if (!settled) fail('Could not connect to the host. Try again.');
        });
        conn.on('iceStateChanged', (state) => {
          if (state === 'failed' && !settled) {
            fail('Could not reach the host. A firewall or network may block the connection.');
          }
        });
      });

      peer.on('error', (err) => {
        const msg = this._friendlyError(err);
        if (!settled) fail(msg);
        else this.handlers.onError?.(msg);
      });
    });
  }

  _onHostMessage(msg, resolve, isSettled, markSettled) {
    if (!msg || !this.party) return;
    const p = this.party;
    if (msg.type === 'welcome' && Array.isArray(msg.members)) {
      p.members = new Map(msg.members.map((m) => [m.id, m]));
      p.members.set(this.selfId, { ...this._selfMember(false), ...(p.members.get(this.selfId) || {}) });
      if (!isSettled()) {
        markSettled();
        this._startClock();
        this._emitMembers();
        resolve(p.code);
      } else {
        this._emitMembers();
      }
    } else if (msg.type === 'members' && Array.isArray(msg.members)) {
      p.members = new Map(msg.members.map((m) => [m.id, m]));
      if (!p.members.has(this.selfId)) {
        p.members.set(this.selfId, this._selfMember(false));
      }
      this._emitMembers();
    } else if (msg.type === 'state' && msg.state) {
      this.handlers.onState?.(msg.state);
    } else if (msg.type === 'clock' && Number.isFinite(msg.host) && Number.isFinite(msg.sent)) {
      const now = performance.now();
      this._clocks.push({ trip: now - msg.sent, offset: msg.host - (now + msg.sent) / 2 });
      if (this._clocks.length > 12) this._clocks.shift();
    } else if (msg.type === 'settings' && msg.settings) {
      this.handlers.onSettings?.(msg.settings);
    } else if (msg.type === 'restart') {
      this.handlers.onRestart?.();
    } else if (msg.type === 'pause') {
      this.handlers.onPause?.(!!msg.on);
    } else if (msg.type === 'start' && msg.payload) {
      this.handlers.onStart?.(msg.payload);
    } else if (msg.type === 'closed') {
      if (isSettled() && this.party) {
        this._resetParty();
        this.handlers.onError?.('The host closed the party.');
      }
    }
  }

  /* ── In-party messages ────────────────────────────────── */

  setPaint(hex) {
    this.paint = hex;
    if (this.session) write(SESSION_KEY, { ...this.session, paint: hex });
    // update the stored account so the paint comes back after a new login
    const accounts = read(ACCOUNT_KEY, []);
    const idx = accounts.findIndex((a) => a.id === this.selfId);
    if (idx >= 0) {
      accounts[idx].paint = hex;
      write(ACCOUNT_KEY, accounts);
    }
    const p = this.party;
    if (!p) return;
    if (p.isHost) {
      const me = p.members.get(this.selfId);
      if (me) me.paint = hex;
      this._broadcast({ type: 'members', members: this._membersArray() });
      this._emitMembers();
    } else if (p.hostConn?.open) {
      try { p.hostConn.send({ type: 'profile', paint: hex, name: this.session?.name || 'Driver' }); } catch { /* noop */ }
    }
  }

  sendState(state) {
    const p = this.party;
    if (!p || !this.session) return;
    const paint = typeof state.paint === 'string' && /^#[0-9a-f]{6}$/i.test(state.paint) ? state.paint : this.paint;
    const payload = { ...state, id: this.selfId, name: this.session.name, paint };
    if (p.isHost) {
      this._broadcast({ type: 'state', state: payload });
    } else if (p.hostConn?.open) {
      try { p.hostConn.send({ type: 'state', state: payload }); } catch { /* noop */ }
    }
  }

  broadcastStart(payload) {
    const p = this.party;
    if (!p || !p.isHost) return;
    this._broadcast({ type: 'start', payload });
  }

  /* Host-only race factors: environment, scenery, AI, difficulty and damage. */
  broadcastSettings(settings) {
    const p = this.party;
    if (!p || !p.isHost) return;
    this._broadcast({ type: 'settings', settings });
  }

  /* Host-only restart: every driver starts the same race again. */
  broadcastRestart() {
    const p = this.party;
    if (!p || !p.isHost) return;
    this._broadcast({ type: 'restart' });
  }

  /* Host-only pause: the race stops, or goes on, for every driver. */
  broadcastPause(on) {
    const p = this.party;
    if (!p || !p.isHost) return;
    this._broadcast({ type: 'pause', on });
  }
}
