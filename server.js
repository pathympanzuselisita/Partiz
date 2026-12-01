const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const GAMES = require('./games');
const db = require('./db');
const pgu = require('./pgu');
const { AI, NAMES: BOT_NAMES, menteurChallenge, loupgarouTalk, loupgarouPeek } = require('./bots');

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
// Les profils se créent et se connectent sur le launcher PGU (un seul profil pour tous les jeux)
const PGU_ONLY = 'Les profils se créent maintenant sur Pathy\'s Gaming Universe : utilise « Se connecter avec PGU ».';
app.post('/api/register', api(() => { throw new db.HttpError(410, PGU_ONLY); }));
app.post('/api/login', api(() => { throw new db.HttpError(410, PGU_ONLY); }));
app.get('/api/pgu', (req, res) => res.json({ url: pgu.PGU_URL, game: pgu.GAME }));
app.post('/api/pgu-login', api(async req => {
  limit(req);
  let claims;
  try { claims = await pgu.verify(req.body?.token); }
  catch (e) { console.error('PGU :', e.message); throw new db.HttpError(503, 'Le service PGU ne répond pas, réessaie dans un instant.'); }
  if (!claims) throw new db.HttpError(401, 'Lien de connexion PGU invalide ou expiré : relance le jeu depuis le launcher.');
  return db.pguLogin(claims, pgu.fetchAvatar);
}));
app.post('/api/logout', api(async req => { await db.logout(tokenOf(req)); return { ok: true }; }));
app.get('/api/me', api(async req => ({ user: db.publicUser(await auth(req)) })));
// Supprimer son profil Partiz (confirmation : retaper son pseudo)
app.delete('/api/me', api(async req => {
  const me = await auth(req);
  await db.deleteUser(me.id, req.body?.confirm);
  for (const s of io.sockets.sockets.values()) if (s.data.user?.id === me.id) { s.data.user = null; s.emit('accountDeleted'); }
  return { ok: true };
}));
// La photo se change sur le profil PGU (elle est recopiée à la connexion suivante)
app.post('/api/avatar', api(() => { throw new db.HttpError(410, 'Change ta photo sur ton profil PGU.'); }));
app.get('/api/avatar/:id', async (req, res) => {
  try {
    const a = await db.getAvatar(Number(req.params.id) || 0);
    if (!a) return res.status(404).end();
    res.set('Cache-Control', 'public, max-age=31536000, immutable').type(a.type).send(a.buf);
  } catch (e) { console.error(e); res.status(500).end(); }
});
app.get('/api/profile/:name', api(req => db.profile(req.params.name)));
// Amis PGU : qui est connecté, dans quel salon (pour rejoindre ou inviter)
function presenceOf(uid) {
  let online = false, room = null;
  for (const s of io.sockets.sockets.values()) if (s.data.user?.id === uid) { online = true; room = rooms.get(s.data.room) || room; }
  return { online, room };
}
app.get('/api/pgu-friends', api(async req => {
  const me = await auth(req), { friends, missing } = await db.pguFriends(me.id);
  return { missing, friends: friends.map(f => {
    const { online, room } = presenceOf(f.id);
    return { ...f, online, room: room ? { code: room.code, game: room.game.name, open: room.status === 'waiting' && room.players.length < maxP(room.game) } : null };
  }) };
}));
app.get('/api/leaderboard', api(async () => ({ top: await db.leaderboard() })));

const COLORS = ['#ff5d73', '#3fa7ff', '#3ddc84', '#ffb03d', '#b47cff', '#ff7ad9'];
const minP = g => g.minPlayers || g.players || 2;
const maxP = g => g.maxPlayers || g.players || 2;
const humans = room => room.players.filter(p => !p.bot);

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

// Chaque joueur reçoit sa propre vue (les cartes des autres restent cachées).
// Les spectateurs reçoivent la vue « neutre » (aucune main visible).
function publicRoom(room, socketId) {
  const me = room.players.findIndex(p => p.id === socketId);
  let state = room.state;
  if (state && room.game.view) state = room.game.view(state, me);
  return {
    code: room.code,
    game: { id: room.game.id, name: room.game.name, emoji: room.game.emoji, minPlayers: minP(room.game), maxPlayers: maxP(room.game), teams: !!room.game.teams },
    isPublic: room.isPublic,
    status: room.status,
    host: humans(room)[0]?.id,
    players: room.players.map(p => ({ id: p.id, name: p.name, color: p.color, wins: p.wins, rematch: room.rematch.has(p.id),
      guest: !p.uid && !p.bot, bot: !!p.bot, level: p.level || null, avatar: p.avatar || null })),
    spectators: room.spectators.map(s => ({ id: s.id, name: s.name })),
    settings: room.settings || null,
    preview: room.game.preview ? room.game.preview(room.players.length, room.settings) : null,
    spectating: room.spectators.some(s => s.id === socketId),
    state,
    forfeit: room.forfeit,
  };
}

function broadcast(room) {
  for (const id of io.sockets.adapter.rooms.get(room.code) || []) {
    io.to(id).emit('room', publicRoom(room, id));
  }
  schedulePhaseTimer(room);
  scheduleBots(room);
}

// Jeux chronométrés (Loup-Garou) : quand le temps d'une étape est écoulé, le jeu passe à la suite
function schedulePhaseTimer(room) {
  clearTimeout(room.phaseTimer);
  const s = room.state;
  if (room.status !== 'playing' || !room.game.timer || !s?.deadline) return;
  const seq = s.seq;
  room.phaseTimer = setTimeout(() => {
    if (rooms.get(room.code) !== room || room.status !== 'playing' || room.state.seq !== seq) return;
    room.game.timer(room.state);
    endIfOver(room);
    broadcast(room);
  }, Math.max(0, s.deadline - Date.now()) + 150);
}

// Envoie un message de chat en respectant les canaux du jeu (meute, fantômes…)
function sendChat(room, p, name, color, text) {
  const s = room.state, g = room.game;
  if (room.status === 'playing' && g.chatChannel) {
    const ch = g.chatChannel(s, p);
    if (!ch) return 'sleep';
    if (ch !== 'all') {
      const label = { wolves: '🐺 Meute', dead: '👻 Fantômes' }[ch] || '';
      for (const id of io.sockets.adapter.rooms.get(room.code) || []) {
        const q = room.players.findIndex(pl => pl.id === id);
        const how = g.hears(s, q, ch);
        if (!how) continue;
        io.to(id).emit('chat', { name: how === 'anon' ? '🐺 Un loup' : name, color: how === 'anon' ? '#ff5d73' : color, text, channel: label, at: Date.now() });
      }
      return 'ok';
    }
  }
  const msg = { name, color, text, at: Date.now() };
  room.chat.push(msg);
  if (room.chat.length > 100) room.chat.shift();
  io.to(room.code).emit('chat', msg);
  return 'ok';
}

function system(room, text) {
  const msg = { system: true, text, at: Date.now() };
  room.chat.push(msg);
  if (room.chat.length > 100) room.chat.shift();
  io.to(room.code).emit('chat', msg);
}

function recolor(room) { room.players.forEach((p, i) => (p.color = COLORS[i])); }

// Les spectateurs prennent les places libres (puis celles des bots) entre deux manches
function seatSpectators(room) {
  let changed = false;
  while (room.spectators.length) {
    if (room.players.length >= maxP(room.game)) {
      const bi = room.players.findIndex(p => p.bot);
      if (bi === -1) break;
      const [bot] = room.players.splice(bi, 1);
      system(room, `🤖 ${bot.name} laisse sa place.`);
    }
    const s = room.spectators.shift();
    room.players.push(s.player);
    system(room, `${s.name} prend place à la table.`);
    changed = true;
  }
  if (changed) recolor(room);
  return changed;
}

function startGame(room) {
  seatSpectators(room);
  const n = room.players.length;
  // On alterne qui commence à chaque manche
  room.state = room.game.init(room.round++ % n, n, room.settings);
  room.status = 'playing';
  room.forfeit = null;
  room.rematch.clear();
}

function endIfOver(room) {
  const s = room.state;
  if (s.winner === null && !s.draw) return;
  room.status = 'over';
  const winners = s.winners || (s.winner !== null ? [s.winner] : []);
  if (winners.length) {
    winners.forEach(i => room.players[i].wins++);
    system(room, `🏆 ${winners.map(i => room.players[i].name).join(' et ')} ${winners.length > 1 ? 'remportent' : 'remporte'} la manche !`);
  } else system(room, 'Match nul !');
  // Les bots sont toujours partants pour une revanche
  room.players.forEach(p => p.bot && room.rematch.add(p.id));
  // XP et niveaux pour les joueurs qui ont un profil (moitié moins contre des bots)
  const factor = room.players.some(p => p.bot) ? 0.5 : 1;
  room.players.forEach(async (p, i) => {
    if (!p.uid) return;
    const result = s.draw ? 'draw' : winners.includes(i) ? 'win' : 'loss';
    try {
      const r = await db.recordResult(p.uid, room.game.id, result, factor);
      if (!r) return;
      refreshUserEverywhere(r.user);
      io.to(p.id).emit('xp', { gain: r.gain, result, levelUp: r.levelUp, user: r.user, bots: factor < 1 });
      if (r.levelUp) system(room, `⭐ ${p.name} passe au niveau ${r.user.level} !`);
    } catch (e) { console.error('XP :', e.message); }
  });
}

// Met à jour la photo / le niveau affichés dans les salons après une modification du profil
function refreshUserEverywhere(user) {
  for (const sock of io.sockets.sockets.values()) if (sock.data.user?.id === user.id) sock.data.user = user;
  for (const room of rooms.values()) {
    let changed = false;
    for (const p of [...room.players, ...room.spectators.map(s => s.player)]) {
      if (p.uid === user.id) { p.avatar = user.avatar; p.level = user.level; changed = true; }
    }
    if (changed) broadcast(room);
  }
}

// Applique un coup (joueur humain ou bot). Renvoie un message d'erreur ou null.
function applyMove(room, p, payload) {
  if (room.status !== 'playing') return 'La partie est terminée.';
  if (!room.game.anyTurn && p !== room.state.turn) return "Ce n'est pas ton tour !";
  const res = room.game.move(room.state, p, payload || {});
  if (typeof res === 'string') return res;
  if (res && res.say) system(room, res.say.replace(/\{(\d+)\}/g, (_, i) => room.players[i]?.name || '?'));
  endIfOver(room);
  broadcast(room);
  return null;
}

// ---------- Bots ----------
function addBot(room) {
  if (room.players.length >= maxP(room.game)) return false;
  const used = new Set(room.players.map(p => p.name));
  const name = BOT_NAMES.find(n => !used.has(n)) || `Bot ${room.players.length + 1}`;
  room.players.push({ id: `bot-${room.code}-${Math.random().toString(36).slice(2, 8)}`, name, bot: true, color: COLORS[room.players.length], wins: 0 });
  system(room, `🤖 ${name} rejoint la partie.`);
  if (room.status === 'over') room.rematch.add(room.players[room.players.length - 1].id);
  return true;
}

function scheduleBots(room) {
  if (room.botBusy) return; // un bot est en train d'enchaîner plusieurs actions
  clearTimeout(room.botTimer);
  room.botTimers?.forEach(clearTimeout);
  room.botTimers = [];
  if (room.status !== 'playing' || !room.players.some(p => p.bot)) return;
  const s = room.state, seq = (room.botSeq = (room.botSeq || 0) + 1);
  const alive = () => rooms.get(room.code) === room && room.botSeq === seq && room.status === 'playing';
  const view = i => (room.game.view ? room.game.view(s, i) : s);

  // Le Menteur : un bot peut crier « Menteur ! » juste après une pose
  if (room.game.id === 'menteur' && s.pending) {
    const challengers = room.players.map((p, i) => [p, i]).filter(([p, i]) => p.bot && i !== s.pending.p && menteurChallenge(view(i), i));
    if (challengers.length) {
      const [, i] = challengers[Math.floor(Math.random() * challengers.length)];
      room.botTimers.push(setTimeout(() => alive() && applyMove(room, i, { type: 'challenge' }), 900 + Math.random() * 700));
    }
  }

  // Jeux où plusieurs joueurs agissent en même temps (Loup-Garou)
  if (room.game.simultaneous) {
    const ph = s.phase, ranges = { night: [1800, 5000], vote: [1500, 5000], day: [8000, 30000], hunter: [2000, 4500] }[ph] || [1500, 4000];
    for (const i of room.game.actors(s)) {
      if (!room.players[i]?.bot) continue;
      room.botTimers.push(setTimeout(() => {
        if (!alive()) return;
        let mv;
        try { mv = AI[room.game.id](view(i), i); } catch (e) { console.error('Bot :', e); return; }
        if (!mv) return;
        const err = applyMove(room, i, mv);
        if (err) console.error(`Bot ${room.game.id} :`, err, JSON.stringify(mv));
      }, ranges[0] + Math.random() * (ranges[1] - ranges[0])));
    }
    // Bot Petite Fille : entrouvre parfois son rideau pendant le tour des loups
    if (room.game.id === 'loupgarou' && s.phase === 'night' && s.step === 'loups' && room.peekSeq !== s.night) {
      const pf = s.roles.findIndex((r, i) => r === 'petitefille' && s.alive[i] && room.players[i]?.bot);
      if (pf !== -1) {
        room.peekSeq = s.night;
        const mv = loupgarouPeek(view(pf));
        if (mv) setTimeout(() => { if (rooms.get(room.code) === room && room.state === s && s.step === 'loups') applyMove(room, pf, mv); }, 800 + Math.random() * 2500);
      }
    }
    // Les bots discutent un peu (une fois par étape)
    if (room.game.id === 'loupgarou' && room.talkSeq !== s.seq && (ph === 'day' || (ph === 'night' && s.step === 'loups'))) {
      room.talkSeq = s.seq;
      room.players.forEach((pl, i) => {
        if (!pl.bot || !s.alive[i]) return;
        const ch = ph === 'day' ? 'day' : s.roles[i] === 'loup' ? 'wolves' : null;
        if (!ch || Math.random() > (ph === 'day' ? 0.45 : 0.5)) return;
        setTimeout(() => {
          if (rooms.get(room.code) !== room || room.state !== s || s.seq !== room.talkSeq) return;
          const line = loupgarouTalk(view(i), i, ch);
          if (line) sendChat(room, i, pl.name, pl.color, line.replace(/\{(\d+)\}/g, (_, k) => room.players[k]?.name || '?'));
        }, 2500 + Math.random() * (ph === 'day' ? 30000 : 10000));
      });
    }
    return;
  }

  const p = s.turn, bot = room.players[p];
  if (!bot?.bot) return;
  let delay = 700 + Math.random() * 600;
  if (room.game.id === 'menteur') delay = 2200 + Math.random() * 800;       // laisse le temps d'accuser
  if (room.game.id.startsWith('billard') && s.shot) delay = (s.shot.frames.length / 100) * 1000 + 900; // attend la fin de l'animation
  room.botTimer = setTimeout(() => {
    if (!alive()) return;
    let moves;
    try { moves = AI[room.game.id](view(p), p); } catch (e) { console.error('Bot :', e); return; }
    moves = Array.isArray(moves) ? moves : [moves];
    // Plusieurs actions (billard : placer la blanche puis tirer) : on les espace un peu
    const play = k => {
      const last = k === moves.length - 1;
      room.botBusy = !last;
      const err = applyMove(room, p, moves[k]);
      if (err) {
        console.error(`Bot ${room.game.id} :`, err, JSON.stringify(moves[k]));
        room.botBusy = false;
        room.botErrors = (room.botErrors || 0) + 1;
        if (room.botErrors <= 5) scheduleBots(room); // nouvel essai
        return;
      }
      room.botErrors = 0;
      if (!last) setTimeout(() => {
        if (rooms.get(room.code) === room && room.status === 'playing' && room.state.turn === p) play(k + 1);
        else { room.botBusy = false; scheduleBots(room); }
      }, 600);
    };
    play(0);
  }, delay);
}

// ---------- Entrées / sorties ----------
function makePlayer(socket, room) {
  const user = socket.data.user;
  return { id: socket.id, name: socket.data.name, color: COLORS[room.players.length], wins: 0,
    uid: user?.id || null, level: user?.level || null, avatar: user?.avatar || null };
}

function joinRoom(socket, room) {
  const user = socket.data.user;
  const all = [...room.players, ...room.spectators.map(s => s.player)];
  if (all.some(p => p.id === socket.id)) return;
  if (user && all.some(p => p.uid === user.id)) return socket.emit('toast', 'Tu es déjà dans ce salon (autre onglet ?).');
  leaveRoom(socket);
  socket.join(room.code);
  socket.data.room = room.code;
  socket.emit('chatHistory', room.chat);
  const free = room.players.length < maxP(room.game);
  if (room.status === 'waiting' && free) {
    room.players.push(makePlayer(socket, room));
    system(room, `${socket.data.name} a rejoint la partie.`);
    // Jeux à nombre fixe de joueurs : la partie démarre dès que la table est pleine
    if (room.players.length === maxP(room.game) && minP(room.game) === maxP(room.game)) startGame(room);
  } else {
    // Partie en cours ou complète : on regarde, et on prend place à la manche suivante
    room.spectators.push({ id: socket.id, name: socket.data.name, player: makePlayer(socket, room) });
    system(room, `👀 ${socket.data.name} regarde la partie${free || room.players.some(p => p.bot) ? ' et jouera à la prochaine manche' : ''}.`);
    if (room.status === 'over') {
      const freeOrBot = free || room.players.some(p => p.bot);
      if (freeOrBot && room.players.every(p => p.bot || room.rematch.has(p.id))) { startGame(room); system(room, 'Nouvelle manche !'); }
    }
  }
  broadcast(room);
  broadcastStats();
}

function leaveRoom(socket) {
  const room = rooms.get(socket.data.room);
  socket.data.room = null;
  if (!room) return;
  socket.leave(room.code);
  const si = room.spectators.findIndex(s => s.id === socket.id);
  if (si !== -1) {
    const [s] = room.spectators.splice(si, 1);
    system(room, `${s.name} ne regarde plus.`);
  }
  const idx = room.players.findIndex(p => p.id === socket.id);
  if (idx !== -1) {
    const [gone] = room.players.splice(idx, 1);
    room.rematch.delete(gone.id);
    if (room.status === 'playing') {
      room.forfeit = gone.name;
      if (room.players.length === 1) room.players[0].wins++;
    }
    room.status = 'waiting';
    room.state = null;
    recolor(room);
    system(room, `${gone.name} a quitté la partie.`);
  }
  // Plus aucun humain : on ferme le salon
  if (!humans(room).length && !room.spectators.length) {
    clearTimeout(room.botTimer); clearTimeout(room.phaseTimer);
    rooms.delete(room.code);
  } else if (idx !== -1) {
    seatSpectators(room);
    if (minP(room.game) === maxP(room.game) && room.players.length === maxP(room.game)) startGame(room);
    broadcast(room);
  } else broadcast(room);
  broadcastStats();
}

// Liste des parties publiques (en attente ou en cours) envoyée à tout le monde
function broadcastStats() {
  const waiting = {}, list = [];
  for (const r of rooms.values()) {
    if (!r.isPublic) continue;
    const open = r.status === 'waiting' && r.players.length < maxP(r.game);
    if (open) waiting[r.game.id] = (waiting[r.game.id] || 0) + humans(r).length;
    list.push({
      code: r.code, game: r.game.id, gameName: r.game.name, status: r.status, open,
      host: humans(r)[0]?.name || r.spectators[0]?.name || '?',
      players: r.players.length, max: maxP(r.game), bots: r.players.filter(p => p.bot).length, spectators: r.spectators.length,
    });
  }
  list.sort((a, b) => b.open - a.open || b.players - a.players);
  io.emit('stats', { online: io.engine.clientsCount, waiting, publicRooms: list.slice(0, 30) });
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
  socket.emit('games', Object.values(GAMES).map(g => ({ id: g.id, name: g.name, emoji: g.emoji, minPlayers: minP(g), maxPlayers: maxP(g), tagline: g.tagline, teams: !!g.teams })));
  broadcastStats();

  socket.on('setName', name => {
    if (socket.data.user) return; // le pseudo d'un profil ne change pas
    const n = clean(name, 16);
    if (n) socket.data.name = n;
  });

  // mode : 'public' | 'private' | 'bots'
  socket.on('create', ({ gameId, isPublic, bots } = {}) => {
    const game = GAMES[gameId];
    if (!game) return;
    const room = { code: newCode(), game, isPublic: !!isPublic, status: 'waiting', players: [], spectators: [], state: null, chat: [], rematch: new Set(), round: 0, forfeit: null,
      settings: game.defaultSettings ? game.defaultSettings() : null };
    rooms.set(room.code, room);
    joinRoom(socket, room);
    if (bots) {
      const n = minP(game) === maxP(game) ? maxP(game) - 1 : Math.min(2, maxP(game) - 1);
      for (let i = 0; i < n; i++) addBot(room);
      if (room.players.length === maxP(game)) startGame(room);
      broadcast(room);
    }
    broadcastStats();
  });

  // Rejoindre par code, par lien ou depuis la liste : toujours possible (spectateur si la partie a commencé)
  socket.on('join', code => {
    const room = rooms.get(clean(code, 4).toUpperCase());
    if (!room) return socket.emit('toast', 'Aucun salon avec ce code.');
    joinRoom(socket, room);
  });

  // Inviter un ami PGU dans son salon
  socket.on('pguInvite', async friendId => {
    const me = socket.data.user, room = rooms.get(socket.data.room), now = Date.now();
    if (!me || !room || now - (socket.data.lastInvite || 0) < 1500) return;
    socket.data.lastInvite = now;
    try {
      const { friends } = await db.pguFriends(me.id);
      if (!friends.some(f => f.id === friendId)) return;
      let sent = 0;
      for (const s of io.sockets.sockets.values()) if (s.data.user?.id === friendId && s.data.room !== room.code) {
        s.emit('pguInvite', { from: me.name, avatar: me.avatar, code: room.code, game: room.game.name }); sent++;
      }
      socket.emit('toast', sent ? 'Invitation envoyée ! 📨' : 'Ton ami n\u2019est pas disponible (hors ligne ou déjà dans ton salon).');
    } catch (e) { console.error('Invitation :', e.message); }
  });

  socket.on('quick', gameId => {
    const game = GAMES[gameId];
    if (!game) return;
    const open = [...rooms.values()].filter(r => r.isPublic && r.game.id === gameId && r.code !== socket.data.room);
    const room = open.find(r => r.status === 'waiting' && r.players.length < maxP(game))
      || open.find(r => r.players.some(p => p.bot)); // sinon, prendre la place d'un bot
    if (room) joinRoom(socket, room);
    else socket.emit('quickCreate', gameId);
  });

  const hostRoom = () => {
    const room = rooms.get(socket.data.room);
    return room && humans(room)[0]?.id === socket.id ? room : null;
  };

  // Jeux à plusieurs : l'hôte lance quand il y a assez de monde
  socket.on('start', () => {
    const room = hostRoom();
    if (!room || room.status !== 'waiting') return;
    if (room.players.length < minP(room.game)) return socket.emit('toast', `Il faut au moins ${minP(room.game)} joueurs.`);
    startGame(room);
    system(room, 'La partie commence !');
    broadcast(room);
    broadcastStats();
  });

  socket.on('addBot', () => {
    const room = hostRoom();
    if (!room || room.status === 'playing') return;
    if (!addBot(room)) return socket.emit('toast', 'La table est complète.');
    if (room.status === 'waiting' && room.players.length === maxP(room.game) && minP(room.game) === maxP(room.game)) startGame(room);
    broadcast(room); broadcastStats();
  });

  socket.on('removeBot', () => {
    const room = hostRoom();
    if (!room || room.status === 'playing') return;
    const i = room.players.map(p => !!p.bot).lastIndexOf(true);
    if (i === -1) return;
    const [b] = room.players.splice(i, 1);
    room.rematch.delete(b.id);
    recolor(room);
    system(room, `🤖 ${b.name} quitte la partie.`);
    broadcast(room); broadcastStats();
  });

  // Réglages de la partie (Loup-Garou) : seulement l'hôte, avant de lancer
  socket.on('settings', data => {
    const room = hostRoom();
    if (!room || !room.game.sanitizeSettings || room.status === 'playing') return;
    room.settings = room.game.sanitizeSettings(data);
    broadcast(room);
  });

  socket.on('setPublic', value => {
    const room = hostRoom();
    if (!room) return;
    room.isPublic = !!value;
    system(room, room.isPublic ? '🌍 La partie est maintenant publique : tout le monde peut la rejoindre.' : '🔒 La partie est maintenant privée (code ou lien uniquement).');
    broadcast(room); broadcastStats();
  });

  socket.on('move', payload => {
    const room = rooms.get(socket.data.room);
    if (!room || room.status !== 'playing') return;
    const p = room.players.findIndex(pl => pl.id === socket.id);
    if (p === -1) return socket.emit('toast', 'Tu regardes cette manche : tu joueras à la prochaine.');
    const err = applyMove(room, p, payload);
    if (err) socket.emit('toast', err);
  });

  // Billard : la visée du joueur est montrée en direct aux autres (rien n'est joué)
  socket.on('aim', a => {
    const room = rooms.get(socket.data.room);
    if (!room || room.status !== 'playing' || !room.game.id.startsWith('billard') || !a) return;
    const p = room.players.findIndex(pl => pl.id === socket.id);
    if (p !== room.state.turn) return;
    const num = (v, lo, hi) => (Number.isFinite(+v) ? Math.max(lo, Math.min(hi, +v)) : null);
    socket.to(room.code).emit('aim', { p, angle: num(a.angle, -10, 10), power: num(a.power, 0, 1), spin: num(a.spin, -1, 1), x: num(a.x, -50, 1050), y: num(a.y, -50, 550) });
  });

  socket.on('rematch', () => {
    const room = rooms.get(socket.data.room);
    if (!room || room.status !== 'over' || !room.players.some(p => p.id === socket.id)) return;
    room.rematch.add(socket.id);
    if (room.players.every(p => room.rematch.has(p.id)) && room.players.length + room.spectators.length >= minP(room.game)) {
      startGame(room);
      system(room, 'Nouvelle manche !');
    }
    broadcast(room);
  });

  socket.on('chat', text => {
    const room = rooms.get(socket.data.room);
    const t = clean(text, 200);
    if (!room || !t) return;
    const pi = room.players.findIndex(p => p.id === socket.id), player = room.players[pi];
    const r = sendChat(room, pi, socket.data.name + (player ? '' : ' 👀'), player?.color, t);
    if (r === 'sleep') socket.emit('toast', '😴 Tu dors… impossible de parler la nuit.');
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
