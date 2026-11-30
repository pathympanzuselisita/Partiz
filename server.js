const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const GAMES = require('./games');
const db = require('./db');

const rooms = new Map(); // code -> room
const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.set('trust proxy', 1); // derrière le proxy HTTPS de Render / Fly.io
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json({ limit: '300kb' }));
// Vérification de santé pour l'hébergeur (Render / Fly.io)
app.get('/api/health', (req, res) => res.json({ ok: true, rooms: rooms.size, online: io.engine.clientsCount }));

// ---------- API des profils ----------
const tokenOf = req => (req.headers.authorization || '').replace(/^Bearer /, '');
const auth = async req => { const u = await db.userFromToken(tokenOf(req)); if (!u) throw new db.HttpError(401, 'Session expirée, reconnecte-toi.'); return u; };
const api = fn => async (req, res) => {
  try { res.json(await fn(req)); }
  catch (e) {
    if (!(e instanceof db.HttpError)) console.error(e);
    res.status(e.status || 500).json({ error: e instanceof db.HttpError ? e.message : 'Erreur du serveur.' });
  }
};
// Limite les tentatives de connexion / création (par adresse IP)
const attempts = new Map();
const limit = req => {
  const now = Date.now(), k = req.ip, a = (attempts.get(k) || []).filter(t => now - t < 10 * 60e3);
  if (a.length >= 20) throw new db.HttpError(429, 'Trop de tentatives, réessaie dans quelques minutes.');
  a.push(now); attempts.set(k, a);
};
app.post('/api/register', api(req => { limit(req); return db.register(req.body?.name, req.body?.password); }));
app.post('/api/login', api(req => { limit(req); return db.login(req.body?.name, req.body?.password); }));
app.post('/api/logout', api(async req => { await db.logout(tokenOf(req)); return { ok: true }; }));
app.get('/api/me', api(async req => ({ user: db.publicUser(await auth(req)) })));
app.post('/api/avatar', api(async req => {
  const user = await db.setAvatar((await auth(req)).id, req.body?.image);
  refreshUserEverywhere(user);
  return { user };
}));
app.get('/api/avatar/:id', async (req, res) => {
  try {
    const a = await db.getAvatar(Number(req.params.id) || 0);
    if (!a) return res.status(404).end();
    res.set('Cache-Control', 'public, max-age=31536000, immutable').type(a.type).send(a.buf);
  } catch (e) { console.error(e); res.status(500).end(); }
});
app.get('/api/profile/:name', api(req => db.profile(req.params.name)));
app.get('/api/leaderboard', api(async () => ({ top: await db.leaderboard() })));

const COLORS = ['#ff5d73', '#3fa7ff', '#3ddc84', '#ffb03d', '#b47cff', '#ff7ad9'];
const minP = g => g.minPlayers || g.players || 2;
const maxP = g => g.maxPlayers || g.players || 2;

function newCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do code = Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  while (rooms.has(code));
  return code;
}

function clean(str, max) {
  return String(str ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

// Chaque joueur reçoit sa propre vue (les cartes des autres restent cachées)
function publicRoom(room, socketId) {
  const me = room.players.findIndex(p => p.id === socketId);
  let state = room.state;
  if (state && room.game.view) state = room.game.view(state, me);
  return {
    code: room.code,
    game: { id: room.game.id, name: room.game.name, emoji: room.game.emoji, minPlayers: minP(room.game), maxPlayers: maxP(room.game) },
    isPublic: room.isPublic,
    status: room.status,
    host: room.players[0]?.id,
    players: room.players.map(p => ({ id: p.id, name: p.name, color: p.color, wins: p.wins, rematch: room.rematch.has(p.id),
      guest: !p.uid, level: p.level || null, avatar: p.avatar || null })),
    state,
    forfeit: room.forfeit,
  };
}

function broadcast(room) {
  for (const id of io.sockets.adapter.rooms.get(room.code) || []) {
    io.to(id).emit('room', publicRoom(room, id));
  }
}

function system(room, text) {
  const msg = { system: true, text, at: Date.now() };
  room.chat.push(msg);
  if (room.chat.length > 100) room.chat.shift();
  io.to(room.code).emit('chat', msg);
}

function startGame(room) {
  const n = room.players.length;
  // On alterne qui commence à chaque manche
  room.state = room.game.init(room.round++ % n, n);
  room.status = 'playing';
  room.forfeit = null;
  room.rematch.clear();
}

function endIfOver(room) {
  const s = room.state;
  if (s.winner === null && !s.draw) return;
  room.status = 'over';
  if (s.winner !== null) {
    room.players[s.winner].wins++;
    system(room, `🏆 ${room.players[s.winner].name} remporte la manche !`);
  } else system(room, 'Match nul !');
  // XP et niveaux pour les joueurs qui ont un profil
  room.players.forEach(async (p, i) => {
    if (!p.uid) return;
    const result = s.draw ? 'draw' : s.winner === i ? 'win' : 'loss';
    try {
      const r = await db.recordResult(p.uid, room.game.id, result);
      if (!r) return;
      refreshUserEverywhere(r.user);
      io.to(p.id).emit('xp', { gain: r.gain, result, levelUp: r.levelUp, user: r.user });
      if (r.levelUp) system(room, `⭐ ${p.name} passe au niveau ${r.user.level} !`);
    } catch (e) { console.error('XP :', e.message); }
  });
}

// Met à jour la photo / le niveau affichés dans les salons après une modification du profil
function refreshUserEverywhere(user) {
  for (const sock of io.sockets.sockets.values()) if (sock.data.user?.id === user.id) sock.data.user = user;
  for (const room of rooms.values()) {
    let changed = false;
    for (const p of room.players) if (p.uid === user.id) { p.avatar = user.avatar; p.level = user.level; changed = true; }
    if (changed) broadcast(room);
  }
}

function joinRoom(socket, room) {
  if (room.players.length >= maxP(room.game)) return socket.emit('toast', 'Ce salon est complet.');
  if (room.status !== 'waiting') return socket.emit('toast', 'La partie a déjà commencé.');
  const user = socket.data.user;
  if (user && room.players.some(p => p.uid === user.id)) return socket.emit('toast', 'Tu es déjà dans ce salon (autre onglet ?).');
  leaveRoom(socket);
  room.players.push({
    id: socket.id, name: socket.data.name, color: COLORS[room.players.length], wins: 0,
    uid: user?.id || null, level: user?.level || null, avatar: user?.avatar || null,
  });
  socket.join(room.code);
  socket.data.room = room.code;
  socket.emit('chatHistory', room.chat);
  system(room, `${socket.data.name} a rejoint la partie.`);
  // Jeux à 2 : la partie démarre dès que le salon est plein
  if (room.players.length === maxP(room.game)) startGame(room);
  broadcast(room);
  broadcastStats();
}

function leaveRoom(socket) {
  const room = rooms.get(socket.data.room);
  socket.data.room = null;
  if (!room) return;
  socket.leave(room.code);
  const idx = room.players.findIndex(p => p.id === socket.id);
  if (idx === -1) return;
  const [gone] = room.players.splice(idx, 1);
  room.rematch.delete(gone.id);
  if (room.players.length === 0) {
    rooms.delete(room.code);
  } else {
    if (room.status === 'playing') {
      room.forfeit = gone.name;
      if (room.players.length === 1) room.players[0].wins++;
    }
    room.status = 'waiting';
    room.state = null;
    room.players.forEach((p, i) => (p.color = COLORS[i]));
    system(room, `${gone.name} a quitté la partie.`);
    broadcast(room);
  }
  broadcastStats();
}

function broadcastStats() {
  const waiting = {};
  for (const r of rooms.values()) {
    if (r.isPublic && r.status === 'waiting' && r.players.length < maxP(r.game)) waiting[r.game.id] = (waiting[r.game.id] || 0) + r.players.length;
  }
  io.emit('stats', { online: io.engine.clientsCount, waiting });
}

// Profil connecté (jeton envoyé à la connexion) ou invité
io.use(async (socket, next) => {
  try { socket.data.user = db.publicUser(await db.userFromToken(socket.handshake.auth?.token)); }
  catch (e) { console.error('Connexion :', e.message); socket.data.user = null; }
  next();
});

io.on('connection', socket => {
  const user = socket.data.user;
  socket.data.name = user ? user.name : `Invité${Math.floor(Math.random() * 900 + 100)}`;
  socket.emit('games', Object.values(GAMES).map(g => ({ id: g.id, name: g.name, emoji: g.emoji, minPlayers: minP(g), maxPlayers: maxP(g), tagline: g.tagline })));
  broadcastStats();

  socket.on('setName', name => {
    if (socket.data.user) return; // le pseudo d'un profil ne change pas
    const n = clean(name, 16);
    if (n) socket.data.name = n;
  });

  socket.on('create', ({ gameId, isPublic } = {}) => {
    const game = GAMES[gameId];
    if (!game) return;
    const room = { code: newCode(), game, isPublic: !!isPublic, status: 'waiting', players: [], state: null, chat: [], rematch: new Set(), round: 0, forfeit: null };
    rooms.set(room.code, room);
    joinRoom(socket, room);
  });

  socket.on('join', code => {
    const room = rooms.get(clean(code, 4).toUpperCase());
    if (!room) return socket.emit('toast', 'Aucun salon avec ce code.');
    if (room.code === socket.data.room) return;
    joinRoom(socket, room);
  });

  socket.on('quick', gameId => {
    const game = GAMES[gameId];
    if (!game) return;
    const room = [...rooms.values()].find(r => r.isPublic && r.game.id === gameId && r.status === 'waiting' && r.players.length < maxP(game) && r.code !== socket.data.room);
    if (room) joinRoom(socket, room);
    else socket.emit('quickCreate', gameId);
  });

  // Jeux à plusieurs : l'hôte lance quand il y a assez de monde
  socket.on('start', () => {
    const room = rooms.get(socket.data.room);
    if (!room || room.status !== 'waiting' || room.players[0]?.id !== socket.id) return;
    if (room.players.length < minP(room.game)) return socket.emit('toast', `Il faut au moins ${minP(room.game)} joueurs.`);
    startGame(room);
    system(room, 'La partie commence !');
    broadcast(room);
    broadcastStats();
  });

  socket.on('move', payload => {
    const room = rooms.get(socket.data.room);
    if (!room || room.status !== 'playing') return;
    const p = room.players.findIndex(pl => pl.id === socket.id);
    if (p === -1) return;
    // Certains jeux (ex. le menteur) autorisent des actions hors de son tour
    if (!room.game.anyTurn && p !== room.state.turn) return socket.emit('toast', "Ce n'est pas ton tour !");
    const res = room.game.move(room.state, p, payload || {});
    if (typeof res === 'string') return socket.emit('toast', res);
    if (res && res.say) system(room, res.say.replace(/\{(\d)\}/g, (_, i) => room.players[i]?.name || '?'));
    endIfOver(room);
    broadcast(room);
  });

  socket.on('rematch', () => {
    const room = rooms.get(socket.data.room);
    if (!room || room.status !== 'over') return;
    room.rematch.add(socket.id);
    if (room.rematch.size === room.players.length && room.players.length >= minP(room.game)) {
      startGame(room);
      system(room, 'Nouvelle manche !');
    }
    broadcast(room);
  });

  socket.on('chat', text => {
    const room = rooms.get(socket.data.room);
    const t = clean(text, 200);
    if (!room || !t) return;
    const player = room.players.find(p => p.id === socket.id);
    const msg = { name: socket.data.name, color: player?.color, text: t, at: Date.now() };
    room.chat.push(msg);
    if (room.chat.length > 100) room.chat.shift();
    io.to(room.code).emit('chat', msg);
  });

  socket.on('react', emoji => {
    const room = rooms.get(socket.data.room);
    if (!room || !['👍', '😂', '😮', '😡', '🔥', 'GG'].includes(emoji)) return;
    io.to(room.code).emit('react', { id: socket.id, emoji });
  });

  socket.on('leave', () => leaveRoom(socket));
  socket.on('disconnect', () => { leaveRoom(socket); broadcastStats(); });
});

db.ready.catch(e => { console.error('Impossible de se connecter à la base de données :', e.message); process.exit(1); });
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Partiz en ligne sur http://localhost:${PORT}`));
