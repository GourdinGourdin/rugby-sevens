// Online 1v1 transport: lobby codes, a reliable message channel between two browsers, heartbeat and clean errors.
// No server of ours: WebRTC data channels through PeerJS (loaded lazily from a CDN, exact version) and the free
// PeerJS cloud broker for signalling. The lobby code is the host's peer id (with a fixed prefix).
// A local transport (BroadcastChannel: two tabs of the same browser) sits behind the same interface for testing
// (?net=local, or offered when the broker can't be reached).
//
//   Rugby.Net.host({ nick, onStatus })        -> Promise<Session>   (session.code = the lobby code)
//   Rugby.Net.join(code, { nick, onStatus })  -> Promise<Session>   (rejects with Error(reason) — see REASONS)
//   session.send(obj) · session.on(type, fn) · session.close(reason) · session.peerNick · session.rtt (ms) · session.role
//   session.onClose(fn(reason)) — 'left' (the other side quit), 'timeout', 'closed'
(function (root) {
  'use strict';
  const R = (root.Rugby = root.Rugby || {});
  const PROTO = 1;                       // bump when the messages change: both sides must match
  const PREFIX = 'sevens7-rugby-v1-';    // peer id namespace on the shared PeerJS broker
  const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // no I L O 0 1
  const CODE_LEN = 5;
  const PEERJS = ['https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js', 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js'];
  const TIMEOUT = 8000;                  // ms without any message = the other side is gone

  const tr = (f, e, v) => (R.I18n ? R.I18n.tr(f, e, v) : e);
  // error codes -> player-facing messages
  const REASONS = {
    broker: () => tr('Serveur de mise en relation injoignable. Vérifie ta connexion, ou teste en local (même navigateur).', 'Matchmaking server unreachable. Check your connection, or test locally (same browser).'),
    script: () => tr('Impossible de charger le module réseau (PeerJS). Vérifie ta connexion.', 'Could not load the network module (PeerJS). Check your connection.'),
    notfound: () => tr('Aucun salon avec ce code. Vérifie le code avec ton adversaire.', 'No lobby with that code. Check the code with your opponent.'),
    badcode: () => tr('Le code fait 5 caractères (lettres et chiffres).', 'The code is 5 characters (letters and digits).'),
    full: () => tr('Ce salon est déjà complet.', 'That lobby is already full.'),
    version: () => tr('Versions du jeu différentes : rechargez la page des deux côtés.', 'Different game versions: reload the page on both sides.'),
    connect: () => tr('Connexion directe impossible (pare-feu ou réseau d’entreprise). Essayez un autre réseau.', 'Direct connection failed (firewall or corporate network). Try another network.'),
    timeout: () => tr('Connexion perdue : plus de nouvelles de l’adversaire.', 'Connection lost: no word from your opponent.'),
    left: () => tr('Ton adversaire a quitté le salon.', 'Your opponent left the lobby.'),
    closed: () => tr('Salon fermé.', 'Lobby closed.'),
    self: () => tr('C’est ton propre salon : ouvre le jeu sur un autre ordinateur ou onglet.', 'That is your own lobby: open the game on another computer or tab.'),
  };
  const reason = (code) => (REASONS[code] ? REASONS[code]() : String(code || ''));
  const fail = (code) => Object.assign(new Error(code), { code });

  function newCode() { let s = ''; for (let i = 0; i < CODE_LEN; i++) s += ALPHABET[Math.floor(Math.random() * ALPHABET.length)]; return s; }
  function cleanCode(s) { const v = String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return v; }
  function validCode(s) { return s.length === CODE_LEN && [...s].every((c) => ALPHABET.includes(c)); }
  function mode() {
    try { const q = new URLSearchParams(location.search).get('net'); if (q === 'local') return 'local'; } catch (e) { /* node */ }
    return R.Net && R.Net.forceLocal ? 'local' : 'p2p';
  }

  // ---------- PeerJS, loaded once on demand ----------
  let peerLib = null;
  function loadPeer() {
    if (root.Peer) return Promise.resolve(root.Peer);
    if (peerLib) return peerLib;
    peerLib = new Promise((resolve, reject) => {
      let i = 0;
      const next = () => {
        if (i >= PEERJS.length) { peerLib = null; reject(fail('script')); return; }
        const s = document.createElement('script');
        s.src = PEERJS[i++]; s.async = true; s.crossOrigin = 'anonymous';
        s.onload = () => (root.Peer ? resolve(root.Peer) : next());
        s.onerror = () => { s.remove(); next(); };
        document.head.appendChild(s);
      };
      next();
    });
    return peerLib;
  }

  // ---------- session: one connection to the other player ----------
  class Session {
    constructor(role, code, nick) {
      this.role = role; this.code = code; this.nick = nick; this.peerNick = '';
      this.handlers = {}; this.closers = []; this.closed = false; this.rtt = 0; this.last = Date.now();
      this.link = null;   // { send(obj), close() }
      this.transport = '';
      this.on('ping', (m) => this.send({ t: 'pong', ts: m.ts }));
      this.on('pong', (m) => { const r = performance.now() - m.ts; this.rtt = this.rtt ? this.rtt * 0.8 + r * 0.2 : r; });
      this.on('bye', () => this._end('left'));
    }
    on(type, fn) { (this.handlers[type] || (this.handlers[type] = [])).push(fn); return () => this.off(type, fn); }
    off(type, fn) { const l = this.handlers[type]; if (l) { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); } }
    onClose(fn) { this.closers.push(fn); }
    send(obj) { if (!this.closed && this.link) try { this.link.send(obj); } catch (e) { /* channel closing */ } }
    _recv(msg) {
      this.last = Date.now();
      if (!msg || typeof msg !== 'object' || !msg.t) return;
      const l = this.handlers[msg.t];
      if (l) for (const f of l.slice()) { try { f(msg); } catch (e) { console.error(e); } }
      const any = this.handlers['*'];
      if (any) for (const f of any.slice()) { try { f(msg); } catch (e) { console.error(e); } }
    }
    _start() {
      // heartbeat both ways; silence for TIMEOUT ms = gone
      this.last = Date.now();
      this.hb = setInterval(() => {
        this.send({ t: 'ping', ts: performance.now() });
        if (Date.now() - this.last > TIMEOUT) this._end('timeout');
      }, 1000);
    }
    close(why) { if (this.closed) return; this.send({ t: 'bye' }); setTimeout(() => this._end(why || 'closed'), 60); }
    _end(why) {
      if (this.closed) return;
      this.closed = true;
      clearInterval(this.hb);
      try { if (this.link) this.link.close(); } catch (e) { /* ignore */ }
      for (const f of this.closers) { try { f(why); } catch (e) { console.error(e); } }
    }
  }

  // the handshake on top of any link: the guest says hello (protocol version, nickname), the host welcomes or rejects
  function hostHandshake(sess, link, accept) {
    let done = false;
    link.onmessage = (m) => {
      if (done) { sess._recv(m); return; }
      if (!m || m.t !== 'hello') return;
      if (m.v !== PROTO) { link.send({ t: 'reject', why: 'version', v: PROTO }); setTimeout(() => link.close(), 400); return; }
      if (sess.link) { link.send({ t: 'reject', why: 'full' }); setTimeout(() => link.close(), 400); return; }
      done = true;
      sess.link = link; sess.peerNick = String(m.nick || '').slice(0, 16) || tr('Adversaire', 'Opponent');
      link.send({ t: 'welcome', v: PROTO, nick: sess.nick });
      sess._start();
      accept();
    };
  }

  // ---------- local transport (BroadcastChannel, same browser) ----------
  function localLink(chan, me, other) {
    const bc = new BroadcastChannel(chan);
    const link = {
      onmessage: null, onclose: null,
      send(obj) { bc.postMessage({ from: me, to: other, d: obj }); },
      close() { try { bc.postMessage({ from: me, to: other, d: { t: 'bye' } }); bc.close(); } catch (e) { /* ignore */ } },
    };
    bc.onmessage = (e) => { const m = e.data; if (m && m.to === me && link.onmessage) link.onmessage(m.d); };
    return link;
  }

  async function hostLocal(sess, onStatus) {
    const code = sess.code;
    // a lobby code already in use in this browser? ask once on the lobby channel
    const probe = new BroadcastChannel('sevens7-lobby-' + code);
    let taken = false;
    probe.onmessage = (e) => { if (e.data && e.data.d && e.data.d.t === 'here') taken = true; };
    probe.postMessage({ from: 'probe', to: 'h', d: { t: 'knock', id: 'probe' } });
    await new Promise((r) => setTimeout(r, 120));
    probe.close();
    if (taken) throw fail('taken');
    const lobby = new BroadcastChannel('sevens7-lobby-' + code);
    sess.transport = 'local';
    sess._lobby = lobby;
    lobby.onmessage = (e) => {
      const m = e.data; if (!m || m.to !== 'h' || !m.d || m.d.t !== 'knock') return;
      if (m.d.id === 'probe') { lobby.postMessage({ from: 'h', to: m.from, d: { t: 'here' } }); return; }
      // a private channel per guest
      const id = m.d.id, link = localLink('sevens7-link-' + code + '-' + id, 'h', 'g');
      lobby.postMessage({ from: 'h', to: m.from, d: { t: 'open', id } });
      hostHandshake(sess, link, () => { if (onStatus) onStatus('connected'); });
    };
    sess.onClose(() => { try { lobby.close(); } catch (e) { /* ignore */ } });
  }

  function joinLocal(sess) {
    return new Promise((resolve, reject) => {
      const code = sess.code, id = Math.random().toString(36).slice(2, 10);
      const lobby = new BroadcastChannel('sevens7-lobby-' + code);
      const tm = setTimeout(() => { lobby.close(); reject(fail('notfound')); }, 2500);
      lobby.onmessage = (e) => {
        const m = e.data; if (!m || m.to !== id || !m.d || m.d.t !== 'open') return;
        clearTimeout(tm); lobby.close();
        const link = localLink('sevens7-link-' + code + '-' + id, 'g', 'h');
        sess.transport = 'local';
        guestHandshake(sess, link, resolve, reject);
      };
      lobby.postMessage({ from: id, to: 'h', d: { t: 'knock', id } });
    });
  }

  function guestHandshake(sess, link, resolve, reject) {
    let done = false;
    const tm = setTimeout(() => { if (!done) { done = true; link.close(); reject(fail('connect')); } }, 12000);
    link.onmessage = (m) => {
      if (done) { sess._recv(m); return; }
      if (!m) return;
      if (m.t === 'reject') { done = true; clearTimeout(tm); link.close(); reject(fail(m.why === 'version' ? 'version' : 'full')); return; }
      if (m.t !== 'welcome') return;
      done = true; clearTimeout(tm);
      if (m.v !== PROTO) { link.close(); reject(fail('version')); return; }
      sess.link = link; sess.peerNick = String(m.nick || '').slice(0, 16) || tr('Hôte', 'Host');
      sess._start();
      resolve(sess);
    };
    link.send({ t: 'hello', v: PROTO, nick: sess.nick });
  }

  // ---------- PeerJS transport ----------
  function connLink(conn) {
    const link = {
      onmessage: null,
      send(obj) { if (conn.open) conn.send(obj); },
      close() { try { conn.close(); } catch (e) { /* ignore */ } },
    };
    conn.on('data', (d) => { if (link.onmessage) link.onmessage(d); });
    return link;
  }

  async function hostP2P(sess, onStatus) {
    const Peer = await loadPeer();
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        await new Promise((resolve, reject) => {
          const peer = new Peer(PREFIX + sess.code, { debug: 0 });
          let opened = false;
          const tm = setTimeout(() => { if (!opened) { peer.destroy(); reject(fail('broker')); } }, 10000);
          peer.on('open', () => { opened = true; clearTimeout(tm); sess.peer = peer; sess.transport = 'p2p'; resolve(); });
          peer.on('error', (e) => {
            const t = e && e.type;
            if (!opened) { clearTimeout(tm); peer.destroy(); reject(fail(t === 'unavailable-id' ? 'taken' : t === 'browser-incompatible' ? 'connect' : 'broker')); return; }
            if (t === 'network' || t === 'server-error' || t === 'socket-error' || t === 'socket-closed') { if (!sess.link && !peer.destroyed) setTimeout(() => { try { peer.reconnect(); } catch (er) { /* ignore */ } }, 1500); }
          });
          peer.on('disconnected', () => { if (!sess.link && !sess.closed && !peer.destroyed) setTimeout(() => { try { peer.reconnect(); } catch (er) { /* ignore */ } }, 1500); });
          peer.on('connection', (conn) => {
            conn.on('open', () => {
              const link = connLink(conn);
              hostHandshake(sess, link, () => { if (onStatus) onStatus('connected'); });
              conn.on('close', () => { if (sess.link === link) sess._end('left'); });
            });
          });
        });
        sess.onClose(() => { try { sess.peer.destroy(); } catch (e) { /* ignore */ } });
        return;
      } catch (e) {
        if (e.code !== 'taken') throw e;
        sess.code = newCode();   // the code is in use on the broker: draw another
      }
    }
    throw fail('broker');
  }

  async function joinP2P(sess) {
    const Peer = await loadPeer();
    return new Promise((resolve, reject) => {
      const peer = new Peer({ debug: 0 });
      let settled = false;
      const done = (err) => { if (settled) return; settled = true; clearTimeout(tm); if (err) { try { peer.destroy(); } catch (e) { /* ignore */ } reject(err); } else resolve(sess); };
      const tm = setTimeout(() => done(fail(peer.open ? 'connect' : 'broker')), 15000);
      peer.on('error', (e) => {
        const t = e && e.type;
        if (t === 'peer-unavailable') done(fail('notfound'));
        else if (!sess.link) done(fail(t === 'network' || t === 'server-error' || t === 'socket-error' ? 'broker' : 'connect'));
      });
      peer.on('open', () => {
        const conn = peer.connect(PREFIX + sess.code, { reliable: true, serialization: 'json' });
        conn.on('open', () => {
          const link = connLink(conn);
          sess.transport = 'p2p'; sess.peer = peer;
          guestHandshake(sess, link, () => done(null), (err) => done(err));
          conn.on('close', () => { if (sess.link === link) sess._end('left'); });
        });
        conn.on('error', () => done(fail('connect')));
      });
      sess.onClose(() => { try { peer.destroy(); } catch (e) { /* ignore */ } });
    });
  }

  const own = new Set();   // lobbies hosted from this tab (joining your own code is refused)
  R.Net = {
    PROTO, CODE_LEN, reason, cleanCode, validCode, mode, forceLocal: false,
    async host(o = {}) {
      const sess = new Session('host', newCode(), o.nick || '');
      if (mode() === 'local') {
        for (let i = 0; i < 4; i++) { try { await hostLocal(sess, o.onStatus); break; } catch (e) { if (e.code !== 'taken' || i === 3) throw e; sess.code = newCode(); } }
      } else await hostP2P(sess, o.onStatus);
      own.add(sess.code);
      sess.onClose(() => own.delete(sess.code));
      return sess;
    },
    async join(code, o = {}) {
      code = cleanCode(code);
      if (!validCode(code)) throw fail('badcode');
      if (own.has(code)) throw fail('self');
      const sess = new Session('guest', code, o.nick || '');
      if (mode() === 'local') return joinLocal(sess);
      return joinP2P(sess);
    },
  };
})(globalThis);
