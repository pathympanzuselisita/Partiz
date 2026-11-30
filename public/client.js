// ---------- Profil (jeton de session gardé dans le navigateur) ----------
const store = {
  get: k => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} },
};
let token = store.get('partiz-token');
let me = null;
const socket = io({ auth: cb => cb({ token }) });
const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

let room = null;
let prevRoom = null;
let games = [];
const selected = {};
let stats = { online: 0, waiting: {} };

// ---------- Pseudo d'invité ----------
const saved = store.get('partiz-name');
if (saved) $('name').value = saved;
function sendName() {
  if (me) return;
  const n = $('name').value.trim();
  if (n) { socket.emit('setName', n); store.set('partiz-name', n); }
}
$('name').addEventListener('change', sendName);
socket.on('connect', () => {
  sendName();
  // Lien d'invitation : /?salon=ABCD
  const code = new URLSearchParams(location.search).get('salon');
  if (code && !room) socket.emit('join', code);
});

// ---------- Toast ----------
let toastTimer;
function toast(msg) {
  $('toast').textContent = msg; $('toast').classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('show'), 2200);
}
socket.on('toast', toast);

// ---------- Accueil ----------
socket.on('games', list => { games = list; renderGames(); });
socket.on('stats', s => { stats = s; $('online').textContent = s.online; renderGames(); renderPublicRooms(); });

function renderGames() {
  const box = $('gameList'); box.innerHTML = '';
  for (const g of games) {
    const card = el('div', 'card');
    const icon = el('img', 'game-icon'); icon.src = `img/jeux/${g.id}.png`; icon.alt = '';
    card.append(icon, el('h3', null, g.name));
    const w = stats.waiting[g.id] || 0;
    const range = g.minPlayers === g.maxPlayers ? g.maxPlayers : `${g.minPlayers} à ${g.maxPlayers}`;
    card.append(el('div', 'meta', (g.tagline ? g.tagline + ' · ' : '') + (w ? `${w} en attente` : `${range} joueurs`)));
    const row = el('div', 'modes');
    const mk = (cls, txt, title, fn) => { const b = el('button', cls, txt); b.title = title; b.onclick = () => { sendName(); fn(); }; row.append(b); };
    mk('btn small', '⚡ Partie rapide', 'Rejoindre une partie publique ou en créer une', () => socket.emit('quick', g.id));
    mk('btn ghost small', '🤖 Contre des bots', 'Jouer tout de suite contre l\u2019ordinateur', () => socket.emit('create', { gameId: g.id, bots: true }));
    mk('btn ghost small', '🌍 Publique', 'Créer une partie que tout le monde peut rejoindre', () => socket.emit('create', { gameId: g.id, isPublic: true }));
    mk('btn ghost small', '🔒 Privée', 'Créer une partie accessible avec le code ou le lien', () => socket.emit('create', { gameId: g.id, isPublic: false }));
    card.append(row); box.append(card);
  }
  // Bientôt disponible
  const soon = el('div', 'card soon');
  // Icône du Loup-Garou (repli sur un loup en emoji si l'image n'est pas encore là)
  const wolf = el('img', 'game-icon'); wolf.src = 'img/jeux/loupgarou.png'; wolf.alt = '';
  wolf.onerror = () => { const f = el('div', 'game-icon wolf'); f.append(el('span', 'moon', '🌕'), el('span', 'wolf-emoji', '🐺')); wolf.replaceWith(f); };
  soon.append(wolf, el('h3', null, 'Loup-Garou'), el('div', 'meta', 'Bluff et déduction · 6 à 12 joueurs'));
  soon.append(el('div', 'soon-badge', 'ça arrive...'));
  box.append(soon);
}

// ---------- Parties publiques ----------
function renderPublicRooms() {
  const box = $('publicRooms'); box.innerHTML = '';
  const list = (stats.publicRooms || []).filter(r => r.code !== room?.code);
  if (!list.length) { box.append(el('div', 'muted empty', 'Aucune partie publique pour l\u2019instant… crée la tienne avec 🌍 Publique !')); return; }
  for (const r of list) {
    const row = el('div', 'pub-row');
    const ic = el('img', 'pub-icon'); ic.src = `img/jeux/${r.game}.png`; ic.alt = '';
    const info = el('div', 'pub-info');
    info.append(el('b', null, r.gameName), el('span', 'muted', `Partie de ${r.host} · ${r.players}/${r.max} joueurs` + (r.bots ? ` (dont ${r.bots} bot${r.bots > 1 ? 's' : ''})` : '') + (r.spectators ? ` · ${r.spectators} 👀` : '')));
    const st = el('span', 'pub-status ' + (r.open ? 'open' : 'live'), r.open ? 'En attente' : r.status === 'playing' ? 'En cours' : 'Entre deux manches');
    const btn = el('button', 'btn small' + (r.open ? '' : ' ghost'), r.open ? 'Rejoindre' : (r.bots || r.players < r.max ? 'Rejoindre (manche suivante)' : 'Regarder'));
    btn.onclick = () => { sendName(); socket.emit('join', r.code); };
    row.append(ic, info, st, btn); box.append(row);
  }
}
socket.on('quickCreate', gameId => socket.emit('create', { gameId, isPublic: true }));

$('joinBtn').onclick = () => { sendName(); socket.emit('join', $('code').value); };
$('code').addEventListener('keydown', e => { if (e.key === 'Enter') $('joinBtn').click(); });

// ---------- Salon ----------
$('leaveBtn').onclick = () => {
  socket.emit('leave'); room = null; prevRoom = null;
  $('board').innerHTML = ''; pool.anim = null; pool.state = null;
  history.replaceState(null, '', '/');
  $('room').classList.add('hidden'); $('home').classList.remove('hidden');
};
$('copyBtn').onclick = () => {
  const link = `${location.origin}/?salon=${room.code}`;
  navigator.clipboard?.writeText(link).then(() => toast('Lien copié ! Envoie-le à ton pote.'), () => toast(`Code : ${room.code}`));
};
$('rematchBtn').onclick = () => socket.emit('rematch');
$('startBtn').onclick = () => socket.emit('start');
$('addBotBtn').onclick = () => socket.emit('addBot');
$('removeBotBtn').onclick = () => socket.emit('removeBot');
$('publicBtn').onclick = () => socket.emit('setPublic', !room.isPublic);

socket.on('room', r => {
  if (!room || room.code !== r.code) window.scrollTo(0, 0);
  prevRoom = room; room = r;
  $('home').classList.add('hidden'); $('room').classList.remove('hidden');
  history.replaceState(null, '', `/?salon=${r.code}`);
  $('roomGame').innerHTML = '';
  const ri = el('img', 'room-icon'); ri.src = `img/jeux/${r.game.id}.png`; ri.alt = '';
  $('roomGame').append(ri, document.createTextNode(r.game.name));
  $('roomCode').textContent = r.code;
  renderRoom();
});

function myIdx() { return room.players.findIndex(p => p.id === socket.id); }
function myTurn() { return room.status === 'playing' && room.state.turn === myIdx(); }

function renderRoom() {
  // Joueurs
  const box = $('players'); box.innerHTML = '';
  const slots = room.status === 'waiting' ? room.game.maxPlayers : room.players.length;
  for (let i = 0; i < slots; i++) {
    const p = room.players[i];
    if (!p) { box.append(el('div', 'player empty', 'Place libre…')); continue; }
    const d = el('div', 'player'); d.dataset.id = p.id;
    if (room.status === 'playing' && room.state.turn === i) d.classList.add('turn');
    const av = avatarEl(p, p.color);
    const info = el('div'); info.style.minWidth = 0;
    const nameRow = el('div', 'pname', p.name + (p.id === socket.id ? ' (toi)' : ''));
    const badge = p.bot ? el('span', 'lvl bot', 'bot') : p.guest ? el('span', 'lvl guest', 'invité') : el('span', 'lvl', `Niv. ${p.level}`);
    if (p.bot) av.textContent = '🤖';
    if (!p.guest && !p.bot) { d.classList.add('clickable'); d.title = 'Voir le profil'; d.onclick = () => openProfile(p.name); }
    info.append(el('div', 'name-row'));
    info.lastChild.append(nameRow, badge);
    info.append(
      el('div', 'sub', `${p.wins} victoire${p.wins > 1 ? 's' : ''}` +
        (room.state?.counts && room.status !== 'waiting' ? ` · 🂠 ${room.state.counts[i]}` : '') +
        (p.rematch ? ' · veut rejouer' : '')));
    d.append(av, info); box.append(d);
  }

  // Statut
  let status = '';
  const g = room.game, n = room.players.length, host = room.host === socket.id;
  const canStart = room.status === 'waiting' && g.minPlayers !== g.maxPlayers && n >= g.minPlayers;
  $('startBtn').classList.toggle('hidden', !(canStart && host));
  const hostName = room.players.find(p => p.id === room.host)?.name || 'l\u2019hôte';
  if (room.status === 'waiting') {
    status = room.forfeit ? `${room.forfeit} est parti. ` : '';
    if (canStart) status += host ? `${n} joueurs prêts — lance la partie quand tu veux !` : `En attente que ${hostName} lance la partie…`;
    else status += host ? `Invite des potes (code ${room.code}) ou ajoute un bot 🤖` : `En attente d'autres joueurs…`;
  }
  else if (room.status === 'playing') status = myTurn() ? '👉 À toi de jouer !' : `Au tour de ${room.players[room.state.turn].name}…`;
  else status = room.state.draw ? '🤝 Match nul !' : room.state.winner === myIdx() ? '🏆 Tu as gagné !' : `😢 ${room.players[room.state.winner].name} a gagné.`;
  if (room.spectating) status = `👀 Tu regardes la partie — tu joueras dès qu'une place se libère. ` + (room.status === 'playing' ? `(au tour de ${room.players[room.state.turn].name})` : '');
  $('status').textContent = status;

  // Réglages de l'hôte : bots et visibilité
  const hc = $('hostControls');
  hc.classList.toggle('hidden', !host || room.status === 'playing');
  const nBots = room.players.filter(p => p.bot).length;
  $('addBotBtn').disabled = n >= g.maxPlayers;
  $('removeBotBtn').classList.toggle('hidden', !nBots);
  $('publicBtn').textContent = room.isPublic ? '🔒 Rendre privée' : '🌍 Rendre publique';
  $('roomVis').textContent = room.isPublic ? '🌍 Publique' : '🔒 Privée';
  $('roomVis').className = 'vis ' + (room.isPublic ? 'pub' : 'priv');
  $('spectators').textContent = room.spectators.length ? `👀 Spectateurs : ${room.spectators.map(x => x.name).join(', ')}` : '';

  const rb = $('rematchBtn');
  rb.classList.toggle('hidden', room.status !== 'over' || room.spectating);
  const iWant = room.players[myIdx()]?.rematch;
  rb.disabled = !!iWant; rb.textContent = iWant ? 'En attente de l\'adversaire…' : 'Rejouer';

  // Plateau
  const board = $('board'); board.innerHTML = '';
  if (!room.state) { board.append(el('div', 'score', '⏳')); return; }
  RENDER[room.game.id](board, room.state);
}

const colorOf = p => room.players[p]?.color || ['#ff5d73', '#3fa7ff'][p] || '#888';

const RENDER = {
  morpion(board, s) {
    const g = el('div', 'ttt');
    s.board.forEach((v, i) => {
      const b = el('button', null, v === null ? '' : v === 0 ? '✕' : '◯');
      if (v !== null) b.style.color = colorOf(v);
      if (s.line?.includes(i)) b.classList.add('win');
      b.disabled = !myTurn() || v !== null;
      b.onclick = () => socket.emit('move', { cell: i });
      g.append(b);
    });
    board.append(g);
  },

  puissance4(board, s) {
    const g = el('div', 'c4' + (myTurn() ? ' my-turn' : ''));
    const isNew = prevRoom?.state && JSON.stringify(prevRoom.state.last) !== JSON.stringify(s.last);
    s.board.forEach((row, r) => row.forEach((v, c) => {
      const b = el('button', 'cell'); b.dataset.col = c;
      if (v !== null) b.style.background = colorOf(v);
      if (isNew && s.last && s.last[0] === r && s.last[1] === c) b.classList.add('drop');
      if (s.line?.some(([rr, cc]) => rr === r && cc === c)) b.classList.add('win');
      b.disabled = !myTurn();
      b.onclick = () => socket.emit('move', { col: c });
      b.onmouseenter = () => g.querySelectorAll(`[data-col="${c}"]`).forEach(x => x.classList.add('col-hover'));
      b.onmouseleave = () => g.querySelectorAll('.col-hover').forEach(x => x.classList.remove('col-hover'));
      g.append(b);
    }));
    board.append(g);
  },

  dames(board, s) {
    const N = 10, mine = myIdx(), flip = mine === 1;
    const g = el('div', 'checkers');
    const playable = myTurn() ? s.moves : [];
    const sel = selected.dames;
    const fromSet = new Set(playable.map(m => m.from));
    const targets = sel == null ? [] : playable.filter(m => m.from === sel);
    const dest = new Map(targets.map((m, k) => [m.path[m.path.length - 1], s.moves.indexOf(m)]));
    const lastSq = new Set(s.last ? [s.last.from, ...s.last.path] : []);
    for (let vr = 0; vr < N; vr++) for (let vc = 0; vc < N; vc++) {
      const r = flip ? N - 1 - vr : vr, c = flip ? N - 1 - vc : vc, id = r * N + c;
      const cell = el('button', 'sq ' + ((r + c) % 2 ? 'dark' : 'light'));
      if (lastSq.has(id)) cell.classList.add('last');
      if (s.last?.cap.includes(id)) cell.classList.add('taken');
      const pc = s.board[r][c];
      if (pc) {
        const piece = el('div', 'piece ' + (pc.p === 0 ? 'white' : 'black') + (pc.k ? ' king' : ''));
        if (pc.k) piece.textContent = '♛';
        cell.append(piece);
      }
      if (fromSet.has(id)) cell.classList.add('can');
      if (sel === id) cell.classList.add('sel');
      if (dest.has(id)) cell.classList.add('dest');
      if (targets.some(m => m.path.slice(0, -1).includes(id))) cell.classList.add('via');
      cell.disabled = (r + c) % 2 === 0;
      cell.onclick = () => {
        if (dest.has(id)) { selected.dames = null; socket.emit('move', { i: dest.get(id) }); }
        else if (fromSet.has(id)) { selected.dames = sel === id ? null : id; renderRoom(); }
      };
      g.append(cell);
    }
    const count = p => s.board.flat().filter(x => x && x.p === p).length;
    const wrap = el('div'); wrap.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:10px;width:100%';
    const info = el('div', 'score', `⚪ ${room.players[0]?.name || '?'} : ${count(0)} pions — ⚫ ${room.players[1]?.name || '?'} : ${count(1)} pions` +
      (myTurn() && s.moves[0]?.cap.length ? ` · ⚠️ Prise obligatoire (${s.moves[0].cap.length})` : ''));
    wrap.append(g, info); board.append(wrap);
  },

  billard(board, s) {
    const wrap = el('div', 'pool');
    const cv = el('canvas'); cv.width = POOL.W + 2 * POOL.RAIL; cv.height = POOL.H + 2 * POOL.RAIL;
    const info = el('div', 'pool-info');
    const ctrl = el('div', 'pool-ctrl');
    const pw = el('input'); pw.type = 'range'; pw.min = 5; pw.max = 100; pw.value = Math.round(pool.power * 100);
    pw.oninput = () => { pool.power = pw.value / 100; };
    const shoot = el('button', 'btn', '🎯 Tirer');
    shoot.onclick = () => { if (!pool.anim) socket.emit('move', { type: 'shoot', angle: pool.aim, power: pool.power }); };
    const lbl = el('label', 'pow', 'Puissance'); lbl.append(pw);
    ctrl.append(lbl, shoot);
    ctrl.classList.toggle('hidden', !myTurn());

    // Groupes et billes restantes
    const groups = el('div', 'pool-groups');
    room.players.forEach((pl, i) => {
      const g = s.groups[i];
      const line = el('div', 'grp');
      const nm = el('b', null, pl.name); nm.style.color = pl.color;
      line.append(nm, document.createTextNode(g ? ` · ${g} ` : ' · groupe pas encore choisi'));
      if (g) s.balls.filter(b => !b.in && (g === 'pleines' ? b.n >= 1 && b.n <= 7 : b.n >= 9)).forEach(b => {
        const m = el('span', 'mini' + (b.n > 8 ? ' stripe' : ''), b.n); m.style.setProperty('--c', BALL_COLORS[b.n > 8 ? b.n - 8 : b.n]); line.append(m);
      });
      groups.append(line);
    });
    info.textContent = s.msg || '';
    if (myTurn() && s.ballInHand) info.textContent += ' ✋ Glisse la bille blanche pour la placer.';
    wrap.append(cv, info, ctrl, groups);
    board.append(wrap);

    // Nouvelle animation ?
    if (s.shot && s.shot.id !== pool.lastShot) {
      if (pool.lastShot !== null || prevRoom?.state?.shot !== undefined) pool.anim = { frames: s.shot.frames, start: performance.now() };
      pool.lastShot = s.shot.id;
    }
    if (!s.shot && pool.lastShot === null) pool.lastShot = 0;
    pool.state = s; pool.ctx = cv.getContext('2d'); pool.cv = cv; pool.drag = null;

    const toWorld = e => {
      const r = cv.getBoundingClientRect();
      return { x: (e.clientX - r.left) * (cv.width / r.width) - POOL.RAIL, y: (e.clientY - r.top) * (cv.height / r.height) - POOL.RAIL };
    };
    cv.addEventListener('pointerdown', e => {
      if (!myTurn() || pool.anim) return;
      const w = toWorld(e), cue = s.balls[0];
      if (s.ballInHand && (cue.in || Math.hypot(w.x - cue.x, w.y - cue.y) < POOL.R * 3)) {
        pool.drag = w; cv.setPointerCapture(e.pointerId);
      } else if (!cue.in) pool.aim = Math.atan2(w.y - cue.y, w.x - cue.x);
    });
    cv.addEventListener('pointermove', e => {
      if (!myTurn() || pool.anim) return;
      const w = toWorld(e), cue = s.balls[0];
      if (pool.drag) pool.drag = w;
      else if (!cue.in && (e.pointerType === 'mouse' || e.buttons)) pool.aim = Math.atan2(w.y - cue.y, w.x - cue.x);
    });
    cv.addEventListener('pointerup', () => {
      if (pool.drag) { socket.emit('move', { type: 'place', x: pool.drag.x, y: pool.drag.y }); pool.drag = null; }
    });
  },

  couleurs(board, s) {
    const wrap = el('div', 'cards-table');
    const mine = myTurn();
    const center = el('div', 'center');
    const deck = el('button', 'ucard back');
    deck.append(el('span', 'deck-count', s.deckCount));
    deck.title = 'Piocher';
    deck.disabled = !mine || s.drawn !== null;
    deck.onclick = () => socket.emit('move', { type: 'draw' });
    const colorChip = el('div', 'color-chip c-' + s.color, `${s.dir === 1 ? '↻' : '↺'}`);
    colorChip.title = 'Couleur demandée';
    center.append(deck, uCard(s.top), colorChip);
    const last = el('div', 'last-action', s.last ? `${room.players[s.last.p]?.name} ${s.last.txt}` : 'Pose une carte de la même couleur ou de la même valeur.');
    const handBox = el('div', 'hand');
    const order = { r: 0, j: 1, v: 2, b: 3, w: 4 };
    [...s.hand].sort((a, b) => order[a.c] - order[b.c] || a.v.localeCompare(b.v, 'fr', { numeric: true })).forEach(c => {
      const ok = s.playable.includes(c.id);
      const b = uCard(c, 'button');
      b.classList.toggle('ok', ok); b.disabled = !ok;
      if (c.id === s.drawn) b.classList.add('drawn');
      b.onclick = () => {
        if (c.c !== 'w') return socket.emit('move', { type: 'play', id: c.id });
        picker.classList.remove('hidden'); picker.dataset.id = c.id;
      };
      handBox.append(b);
    });
    const picker = el('div', 'picker hidden');
    picker.append(el('div', null, 'Choisis une couleur :'));
    const row = el('div', 'row');
    for (const [k, n] of [['r', 'Rouge'], ['j', 'Jaune'], ['v', 'Vert'], ['b', 'Bleu']]) {
      const b = el('button', 'pick c-' + k, n);
      b.onclick = () => { socket.emit('move', { type: 'play', id: +picker.dataset.id, color: k }); picker.classList.add('hidden'); };
      row.append(b);
    }
    picker.append(row);
    const acts = el('div', 'row');
    if (mine && s.drawn !== null) { const pass = el('button', 'btn ghost', 'Passer'); pass.onclick = () => socket.emit('move', { type: 'pass' }); acts.append(pass); }
    wrap.append(center, last, picker, el('div', 'hand-label', `Ta main (${s.hand.length})`), handBox, acts);
    board.append(wrap);
  },

  menteur(board, s) {
    const wrap = el('div', 'cards-table');
    const mi = myIdx();
    const sel = (selected.menteur ||= new Set());
    for (const id of [...sel]) if (!s.hand.some(c => c.id === id)) sel.delete(id);
    const center = el('div', 'center');
    const pile = el('div', 'pile' + (s.pileCount ? '' : ' empty'));
    for (let i = 0; i < Math.min(s.pileCount, 6); i++) { const c = el('div', 'pcard back'); c.style.left = '12px'; c.style.top = '8px'; c.style.transform = `translate(${i * 3}px, ${-i * 2}px) rotate(${(i * 37 % 15) - 7}deg)`; pile.append(c); }
    pile.append(el('div', 'pile-count', s.pileCount ? `${s.pileCount} carte${s.pileCount > 1 ? 's' : ''}` : 'Tas vide'));
    const ask = el('div', 'ask');
    ask.append(el('div', 'ask-label', 'Valeur à annoncer'), el('div', 'ask-rank', RANK_NAMES[s.rank]));
    center.append(pile, ask);
    wrap.append(center);

    if (s.pending) {
      const pd = el('div', 'pending');
      const who = room.players[s.pending.p]?.name;
      pd.append(el('div', null, `${who} dit avoir posé ${s.pending.count} × ${RANK_NAMES[s.pending.rank]}${s.pending.lastCards ? ' — ses dernières cartes !' : ''}`));
      const row = el('div', 'row');
      if (mi !== s.pending.p && room.status === 'playing') {
        const liar = el('button', 'btn liar', '🤥 Menteur !'); liar.onclick = () => socket.emit('move', { type: 'challenge' }); row.append(liar);
      }
      if (s.pending.lastCards && myTurn()) {
        const ok = el('button', 'btn ghost', '😇 Je te crois'); ok.onclick = () => socket.emit('move', { type: 'accept' }); row.append(ok);
      }
      pd.append(row); wrap.append(pd);
    }
    if (s.reveal) {
      const rv = el('div', 'reveal ' + (s.reveal.liar ? 'lie' : 'truth'));
      rv.append(el('div', null, `${room.players[s.reveal.target]?.name} avait annoncé ${s.reveal.cards.length} × ${RANK_NAMES[s.reveal.rank]} : ` +
        (s.reveal.liar ? 'MENSONGE !' : 'c\'était vrai !') + ` ${room.players[s.reveal.loser]?.name} ramasse ${s.reveal.taken} cartes.`));
      const cs = el('div', 'row'); s.reveal.cards.forEach(c => cs.append(pCard(c, c.r !== s.reveal.rank ? 'bad' : 'good'))); rv.append(cs);
      wrap.append(rv);
    }

    const handBox = el('div', 'hand');
    [...s.hand].sort((a, b) => a.r - b.r || a.s.localeCompare(b.s)).forEach(c => {
      const b = pCard(c, sel.has(c.id) ? 'sel' : '', 'button');
      b.disabled = !myTurn() || (s.pending?.lastCards);
      b.onclick = () => { if (sel.has(c.id)) sel.delete(c.id); else if (sel.size < 4) sel.add(c.id); else toast('4 cartes maximum'); renderRoom(); };
      handBox.append(b);
    });
    wrap.append(el('div', 'hand-label', `Ta main (${s.hand.length})`), handBox);
    if (myTurn() && !s.pending?.lastCards) {
      const play = el('button', 'btn', sel.size ? `Poser ${sel.size} carte${sel.size > 1 ? 's' : ''} en annonçant « ${RANK_NAMES[s.rank]} »` : 'Sélectionne 1 à 4 cartes');
      play.disabled = !sel.size;
      play.onclick = () => { socket.emit('move', { type: 'play', ids: [...sel] }); sel.clear(); };
      wrap.append(play);
    }
    board.append(wrap);
  },

  pipopipette(board, s) {
    const n = s.n, size = 2 * n + 1;
    const wrap = el('div'); wrap.style.display = 'flex'; wrap.style.flexDirection = 'column'; wrap.style.alignItems = 'center'; wrap.style.gap = '10px';
    const g = el('div', 'dots');
    g.style.gridTemplateColumns = Array.from({ length: size }, (_, i) => (i % 2 ? 'var(--g)' : '12px')).join(' ');
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const r = y >> 1, c = x >> 1;
      if (y % 2 === 0 && x % 2 === 0) g.append(el('div', 'd'));
      else if (y % 2 === 0) g.append(line('h', r, c, s.h[r][c]));
      else if (x % 2 === 0) g.append(line('v', r, c, s.v[r][c]));
      else {
        const owner = s.boxes[r][c];
        const b = el('div', 'box', owner === null ? '' : room.players[owner]?.name[0].toUpperCase() || '');
        if (owner !== null) b.style.background = colorOf(owner) + '55';
        g.append(b);
      }
    }
    function line(kind, r, c, v) {
      const b = el('button', kind);
      if (v !== null) b.style.background = colorOf(v);
      b.disabled = !myTurn() || v !== null;
      b.onclick = () => socket.emit('move', { kind, r, c });
      return b;
    }
    const sc = el('div', 'score', `Carrés : ${room.players[0]?.name || '?'} ${s.score[0]} — ${s.score[1]} ${room.players[1]?.name || '?'}`);
    wrap.append(g, sc); board.append(wrap);
  },
};

// ---------- Chat ----------
function addMsg(m) {
  const box = $('messages');
  const d = el('div', 'msg' + (m.system ? ' sys' : ''));
  if (m.system) d.textContent = m.text;
  else { const b = el('b', null, m.name + ' :'); b.style.color = m.color || 'var(--accent)'; d.append(b, document.createTextNode(m.text)); }
  box.append(d); box.scrollTop = box.scrollHeight;
}
socket.on('chatHistory', list => { $('messages').innerHTML = ''; list.forEach(addMsg); });
socket.on('chat', addMsg);
$('chatForm').onsubmit = e => {
  e.preventDefault();
  const t = $('chatInput').value.trim();
  if (t) socket.emit('chat', t);
  $('chatInput').value = '';
};

// ---------- Réactions ----------
document.querySelectorAll('.reacts button').forEach(b => (b.onclick = () => socket.emit('react', b.textContent)));
socket.on('react', ({ id, emoji }) => {
  const p = document.querySelector(`.player[data-id="${id}"]`);
  if (!p) return;
  const bub = el('div', 'bubble', emoji); p.append(bub);
  setTimeout(() => bub.remove(), 1700);
});

// ---------- Billard : dessin ----------
const POOL = { W: 1000, H: 500, R: 11, RAIL: 42 };
const POCKETS = [[0, 0], [500, -6], [1000, 0], [0, 500], [500, 506], [1000, 500]];
const BALL_COLORS = { 1: '#f5c518', 2: '#1f5fd1', 3: '#d62828', 4: '#6a2c91', 5: '#f77f00', 6: '#138a3d', 7: '#8a2323', 8: '#111' };
const pool = { aim: Math.PI, power: 0.6, anim: null, lastShot: null, state: null, ctx: null, drag: null };

function drawBall(ctx, n, x, y, R) {
  ctx.save();
  ctx.beginPath(); ctx.arc(x + 2, y + 3, R, 0, 7); ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fill();
  ctx.beginPath(); ctx.arc(x, y, R, 0, 7); ctx.clip();
  if (n === 0) ctx.fillStyle = '#f8f6ee';
  else if (n > 8) ctx.fillStyle = '#f8f6ee';
  else ctx.fillStyle = BALL_COLORS[n];
  ctx.fillRect(x - R, y - R, 2 * R, 2 * R);
  if (n > 8) { ctx.fillStyle = BALL_COLORS[n - 8]; ctx.fillRect(x - R, y - R * 0.55, 2 * R, R * 1.1); }
  if (n > 0) {
    ctx.beginPath(); ctx.arc(x, y, R * 0.5, 0, 7); ctx.fillStyle = '#fff'; ctx.fill();
    ctx.fillStyle = '#111'; ctx.font = `bold ${n > 9 ? 8 : 9}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(n, x, y + 0.5);
  }
  const g = ctx.createRadialGradient(x - R * 0.4, y - R * 0.4, 1, x, y, R);
  g.addColorStop(0, 'rgba(255,255,255,.55)'); g.addColorStop(0.4, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,0,0,.25)');
  ctx.fillStyle = g; ctx.fillRect(x - R, y - R, 2 * R, 2 * R);
  ctx.restore();
}

function poolFrame(now) {
  requestAnimationFrame(poolFrame);
  const ctx = pool.ctx, s = pool.state;
  if (!ctx || !room || !pool.cv.isConnected || !s) return;
  const { W, H, R, RAIL } = POOL;
  // Positions : animation en cours ou état final
  let pos = s.balls.map(b => ({ ...b }));
  if (pool.anim) {
    const f = pool.anim.frames, i = Math.max(0, Math.floor((now - pool.anim.start) / 1000 * 100));
    if (i >= f.length) { pool.anim = null; renderRoom(); return; }
    pos = s.balls.map((b, k) => ({ n: b.n, x: f[i][2 * k], y: f[i][2 * k + 1], in: f[i][2 * k] === -1 }));
  }
  if (pool.drag) Object.assign(pos[0], { x: pool.drag.x, y: pool.drag.y, in: false });

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W + 2 * RAIL, H + 2 * RAIL);
  // Bois
  ctx.fillStyle = '#6b3f1d'; roundRect(ctx, 0, 0, W + 2 * RAIL, H + 2 * RAIL, 26); ctx.fill();
  ctx.strokeStyle = '#8a5a30'; ctx.lineWidth = 3; roundRect(ctx, 6, 6, W + 2 * RAIL - 12, H + 2 * RAIL - 12, 22); ctx.stroke();
  // Mouches
  ctx.fillStyle = '#f0d9a8';
  for (const fx of [0.125, 0.25, 0.375, 0.625, 0.75, 0.875]) { dot(ctx, RAIL + W * fx, RAIL / 2, 3); dot(ctx, RAIL + W * fx, H + RAIL * 1.5, 3); }
  for (const fy of [0.25, 0.5, 0.75]) { dot(ctx, RAIL / 2, RAIL + H * fy, 3); dot(ctx, W + RAIL * 1.5, RAIL + H * fy, 3); }
  ctx.translate(RAIL, RAIL);
  // Tapis
  const felt = ctx.createRadialGradient(W / 2, H / 2, 50, W / 2, H / 2, W * 0.6);
  felt.addColorStop(0, '#1f8f5a'); felt.addColorStop(1, '#14653f');
  ctx.fillStyle = felt; ctx.fillRect(-8, -8, W + 16, H + 16);
  ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 8; ctx.strokeRect(-4, -4, W + 8, H + 8);
  if (!s.broke) { ctx.setLineDash([6, 8]); ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(250, 0); ctx.lineTo(250, H); ctx.stroke(); ctx.setLineDash([]); }
  dot(ctx, 700, H / 2, 3, 'rgba(255,255,255,.3)');
  // Poches
  for (const [px, py] of POCKETS) { dot(ctx, px, py, 23, '#0b0b0b'); dot(ctx, px, py, 18, '#000'); }

  // Visée
  const cue = pos[0];
  const aiming = myTurn() && !pool.anim && !cue.in && !pool.drag && room.status === 'playing';
  if (aiming) {
    const dx = Math.cos(pool.aim), dy = Math.sin(pool.aim);
    let t = Infinity, hit = null;
    for (const b of pos) {
      if (b.n === 0 || b.in) continue;
      const fx = cue.x - b.x, fy = cue.y - b.y, bq = fx * dx + fy * dy, c = fx * fx + fy * fy - 4 * R * R, disc = bq * bq - c;
      if (disc < 0) continue;
      const tt = -bq - Math.sqrt(disc);
      if (tt > 0 && tt < t) { t = tt; hit = b; }
    }
    if (!hit) t = Math.min(dx > 0 ? (W - R - cue.x) / dx : dx < 0 ? (R - cue.x) / dx : Infinity, dy > 0 ? (H - R - cue.y) / dy : dy < 0 ? (R - cue.y) / dy : Infinity);
    const gx = cue.x + dx * t, gy = cue.y + dy * t;
    ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = 2; ctx.setLineDash([8, 6]);
    ctx.beginPath(); ctx.moveTo(cue.x, cue.y); ctx.lineTo(gx, gy); ctx.stroke(); ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(gx, gy, R, 0, 7); ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.stroke();
    if (hit) {
      const ox = hit.x - gx, oy = hit.y - gy, ol = Math.hypot(ox, oy) || 1;
      ctx.strokeStyle = 'rgba(255,220,120,.85)'; ctx.beginPath(); ctx.moveTo(hit.x, hit.y); ctx.lineTo(hit.x + ox / ol * 70, hit.y + oy / ol * 70); ctx.stroke();
    }
  }
  for (const b of pos) if (!b.in) drawBall(ctx, b.n, b.x, b.y, R);
  // Queue
  if (aiming) {
    const back = R + 8 + pool.power * 45, len = 380;
    const dx = Math.cos(pool.aim), dy = Math.sin(pool.aim);
    const x1 = cue.x - dx * back, y1 = cue.y - dy * back, x2 = cue.x - dx * (back + len), y2 = cue.y - dy * (back + len);
    const g = ctx.createLinearGradient(x1, y1, x2, y2);
    g.addColorStop(0, '#f4f1e6'); g.addColorStop(0.04, '#3a7bd5'); g.addColorStop(0.07, '#e8c48a'); g.addColorStop(0.7, '#b07a3c'); g.addColorStop(1, '#2b1a0c');
    ctx.strokeStyle = 'rgba(0,0,0,.3)'; ctx.lineWidth = 9; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x1 + 3, y1 + 5); ctx.lineTo(x2 + 3, y2 + 5); ctx.stroke();
    ctx.strokeStyle = g; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }
}
function dot(ctx, x, y, r, c) { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); if (c) ctx.fillStyle = c; ctx.fill(); }
function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
requestAnimationFrame(poolFrame);

// ---------- Cartes ----------
const RANK_NAMES = ['As', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'Valet', 'Dame', 'Roi'];
const RANK_SHORT = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'V', 'D', 'R'];
const U_SYM = { sens: '⇄', passe: '⊘', joker: '★' };
function uCard(c, tag = 'div') {
  const d = el(tag, 'ucard c-' + c.c);
  const sym = U_SYM[c.v] || c.v;
  d.append(el('span', 'corner tl', sym), el('span', 'big', sym), el('span', 'corner br', sym));
  return d;
}
function pCard(c, extra = '', tag = 'div') {
  const red = c.s === '♥' || c.s === '♦';
  const d = el(tag, 'pcard ' + (red ? 'red ' : '') + extra);
  d.append(el('span', 'pr', RANK_SHORT[c.r]), el('span', 'ps', c.s));
  return d;
}

// ================== PROFILS, NIVEAUX, PHOTOS ==================
const GAME_NAMES = () => Object.fromEntries(games.map(g => [g.id, `${g.emoji} ${g.name}`]));

function avatarEl(u, color = '#7b3fe4', cls = 'avatar') {
  const d = el('div', cls);
  if (u?.avatar) { const img = el('img'); img.src = u.avatar; img.alt = ''; d.append(img); }
  else { d.textContent = (u?.name || '?')[0].toUpperCase(); d.style.background = color; }
  return d;
}
function xpBar(u, big) {
  const wrap = el('div', 'xpbar' + (big ? ' big' : ''));
  const fill = el('div', 'fill'); fill.style.width = `${Math.min(100, (u.into / u.need) * 100)}%`;
  wrap.append(fill, el('span', null, `${u.into} / ${u.need} XP`));
  return wrap;
}

async function apiCall(path, body, method = body ? 'POST' : 'GET') {
  const res = await fetch(path, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Erreur réseau');
  return data;
}

function setSession(t, user) {
  token = t; me = user; store.set('partiz-token', t);
  renderMe(); loadLeaderboard();
  // reconnexion pour que le serveur reconnaisse le profil
  socket.disconnect().connect();
}

function renderMe() {
  const chip = $('meChip');
  chip.innerHTML = '';
  $('authBox').classList.toggle('hidden', !!me);
  $('welcomeBox').classList.toggle('hidden', !me);
  chip.classList.toggle('hidden', !me);
  if (!me) return;
  chip.append(avatarEl(me, undefined, 'avatar sm'), el('span', 'chip-name', me.name), el('span', 'lvl', `Niv. ${me.level}`));
  chip.onclick = () => openProfile(me.name);
  const w = $('welcomeBox'); w.innerHTML = '';
  const av = avatarEl(me, undefined, 'avatar xl'); av.title = 'Changer ma photo'; av.classList.add('clickable');
  av.onclick = () => $('avatarInput').click();
  const txt = el('div', 'welcome-txt');
  txt.append(el('div', 'hello', `Salut ${me.name} !`));
  const lv = el('div', 'level-line'); lv.append(el('span', 'lvl big', `Niveau ${me.level}`), el('span', 'muted', `${me.wins} victoire${me.wins > 1 ? 's' : ''} · ${me.games} partie${me.games > 1 ? 's' : ''}`));
  txt.append(lv, xpBar(me, true));
  const btn = el('button', 'btn ghost small', '👤 Mon profil'); btn.onclick = () => openProfile(me.name);
  txt.append(btn);
  w.append(av, txt);
}

// --- Création / connexion ---
let authMode = 'register', pendingPhoto = null;
document.querySelectorAll('.tab').forEach(t => t.onclick = () => {
  authMode = t.dataset.tab;
  document.querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x === t));
  $('authSubmit').textContent = authMode === 'register' ? 'Créer mon profil' : 'Me connecter';
  $('photoPick').classList.toggle('hidden', authMode !== 'register');
  $('authPass').autocomplete = authMode === 'register' ? 'new-password' : 'current-password';
  $('authError').textContent = '';
});
$('guestToggle').onclick = () => $('guestBox').classList.toggle('hidden');
$('authForm').onsubmit = async e => {
  e.preventDefault();
  $('authError').textContent = '';
  $('authSubmit').disabled = true;
  try {
    const { token: t, user } = await apiCall(`/api/${authMode}`, { name: $('authName').value, password: $('authPass').value });
    token = t;
    let u = user;
    if (authMode === 'register' && pendingPhoto) u = (await apiCall('/api/avatar', { image: pendingPhoto })).user;
    setSession(t, u);
    $('authPass').value = '';
    toast(authMode === 'register' ? `Bienvenue sur Partiz, ${u.name} ! 🎉` : `Re-bonjour ${u.name} !`);
  } catch (err) { $('authError').textContent = err.message; }
  $('authSubmit').disabled = false;
};

// --- Photo : recadrée en carré 192×192 et compressée dans le navigateur ---
async function shrinkPhoto(file) {
  if (!file || !file.type.startsWith('image/')) throw new Error('Choisis une image.');
  const bmp = await createImageBitmap(file);
  const S = 192, c = document.createElement('canvas'); c.width = c.height = S;
  const side = Math.min(bmp.width, bmp.height);
  c.getContext('2d').drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, S, S);
  return c.toDataURL('image/jpeg', 0.85);
}
$('photoInput').onchange = async e => {
  try {
    pendingPhoto = await shrinkPhoto(e.target.files[0]);
    const pv = $('photoPreview'); pv.innerHTML = ''; const img = el('img'); img.src = pendingPhoto; pv.append(img);
  } catch (err) { toast(err.message); }
};
$('avatarInput').onchange = async e => {
  try {
    const image = await shrinkPhoto(e.target.files[0]);
    me = (await apiCall('/api/avatar', { image })).user;
    renderMe(); loadLeaderboard(); toast('Photo de profil mise à jour 📸');
    if (!$('profileModal').classList.contains('hidden')) openProfile(me.name);
  } catch (err) { toast(err.message); }
  e.target.value = '';
};

// --- Fiche profil ---
async function openProfile(name) {
  let p;
  try { p = await apiCall(`/api/profile/${encodeURIComponent(name)}`); } catch (err) { return toast(err.message); }
  const mine = me && me.id === p.id;
  const card = $('profileCard'); card.innerHTML = '';
  const close = el('button', 'close', '✕'); close.onclick = closeProfile;
  const av = avatarEl(p, undefined, 'avatar xxl');
  if (mine) { av.classList.add('clickable'); av.title = 'Changer ma photo'; av.onclick = () => $('avatarInput').click(); }
  const head = el('div', 'profile-head');
  head.append(av, el('h3', null, p.name), el('div', 'lvl big', `Niveau ${p.level}`));
  if (mine) { const ch = el('button', 'link', '📷 Changer ma photo'); ch.onclick = () => $('avatarInput').click(); head.append(ch); }
  const nums = el('div', 'profile-nums');
  for (const [v, l] of [[`#${p.rank}`, 'classement'], [p.wins, 'victoires'], [p.games, 'parties'], [p.games ? Math.round(100 * p.wins / p.games) + '%' : '—', 'réussite']]) {
    const b = el('div'); b.append(el('b', null, v), el('span', null, l)); nums.append(b);
  }
  const tbl = el('div', 'profile-stats');
  const names = GAME_NAMES();
  if (p.stats.length) for (const st of p.stats) {
    const row = el('div', 'stat-row');
    row.append(el('span', null, names[st.game] || st.game), el('span', 'muted', `${st.wins} V / ${st.played} parties`));
    tbl.append(row);
  } else tbl.append(el('div', 'muted', 'Pas encore de partie jouée.'));
  card.append(close, head, xpBar(p, true), nums, el('h4', null, 'Par jeu'), tbl,
    el('div', 'muted small', `Membre depuis le ${new Date(p.since).toLocaleDateString('fr-FR')}`));
  if (mine) {
    const out = el('button', 'btn ghost small', 'Se déconnecter');
    out.onclick = async () => {
      try { await apiCall('/api/logout', {}); } catch {}
      token = null; me = null; store.set('partiz-token', null);
      closeProfile(); renderMe(); socket.disconnect().connect(); toast('Déconnecté');
    };
    card.append(out);
  }
  $('profileModal').classList.remove('hidden');
}
function closeProfile() { $('profileModal').classList.add('hidden'); }
$('profileModal').onclick = e => { if (e.target.id === 'profileModal') closeProfile(); };
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeProfile(); });

// --- XP de fin de partie ---
socket.on('xp', ({ gain, result, levelUp, user, bots }) => {
  me = user; renderMe();
  const label = { win: 'Victoire', draw: 'Match nul', loss: 'Bien joué' }[result];
  toast(`${label} : +${gain} XP` + (bots ? ' (contre des bots : XP ÷ 2)' : ''));
  if (levelUp) {
    const lu = $('levelUp'); lu.innerHTML = '';
    lu.append(el('div', 'lu-star', '⭐'), el('div', 'lu-title', 'Niveau supérieur !'), el('div', 'lu-level', `Niveau ${user.level}`));
    lu.classList.remove('hidden');
    setTimeout(() => lu.classList.add('hidden'), 2800);
  }
  loadLeaderboard();
});
$('levelUp').onclick = () => $('levelUp').classList.add('hidden');

// --- Classement ---
async function loadLeaderboard() {
  let top = [];
  try { ({ top } = await apiCall('/api/leaderboard')); } catch { return; }
  const box = $('leaderboard'); box.innerHTML = '';
  if (!top.length) { box.append(el('div', 'muted', 'Personne pour l’instant… crée ton profil et sois le premier !')); return; }
  top.forEach((u, i) => {
    const row = el('button', 'lb-row' + (me && me.id === u.id ? ' me' : ''));
    row.append(el('span', 'lb-rank', ['🥇', '🥈', '🥉'][i] || `${i + 1}`), avatarEl(u, undefined, 'avatar sm'),
      el('span', 'lb-name', u.name), el('span', 'lvl', `Niv. ${u.level}`), el('span', 'muted', `${u.xp} XP`));
    row.onclick = () => openProfile(u.name);
    box.append(row);
  });
}

// --- Démarrage ---
(async () => {
  if (token) {
    try { me = (await apiCall('/api/me')).user; }
    catch { token = null; store.set('partiz-token', null); }
  }
  renderMe(); loadLeaderboard();
})();
