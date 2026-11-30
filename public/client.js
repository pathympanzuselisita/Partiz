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
  const wolf = el('div', 'game-icon wolf'); wolf.append(el('span', 'moon', '🌕'), el('span', 'wolf-emoji', '🐺'));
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
  roomEffects(prevRoom, r);
});

function myIdx() { return room ? room.players.findIndex(p => p.id === socket.id) : -1; }
function myTurn() { return !!room && room.status === 'playing' && room.state.turn === myIdx(); }

function renderRoom() {
  if (!room) return;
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
  $('status').classList.toggle('myturn', myTurn());
  $('players').classList.toggle('hidden', ['couleurs', 'menteur'].includes(g.id) && room.status !== 'waiting');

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
    if (s.line) {
      const pos = i => [((i % 3) + 0.5) * 100 / 3, (Math.floor(i / 3) + 0.5) * 100 / 3];
      const [x1, y1] = pos(s.line[0]), [x2, y2] = pos(s.line[2]);
      g.insertAdjacentHTML('beforeend', `<svg class="strike" viewBox="0 0 100 100"><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" /></svg>`);
    }
    board.append(g);
  },

  puissance4(board, s) {
    const g = el('div', 'c4' + (myTurn() ? ' my-turn' : ''));
    g.style.setProperty('--me', colorOf(myIdx()));
    const isNew = false;
    s.board.forEach((row, r) => row.forEach((v, c) => {
      const b = el('button', 'cell'); b.dataset.col = c;
      if (v !== null) b.style.background = colorOf(v);
      if (isNew && s.last && s.last[0] === r && s.last[1] === c) b.classList.add('drop');
      if (s.line?.some(([rr, cc]) => rr === r && cc === c)) b.classList.add('win');
      b.disabled = !myTurn();
      b.onclick = () => socket.emit('move', { col: c });
      b.onmouseenter = () => { g.querySelectorAll(`[data-col="${c}"]`).forEach(x => x.classList.add('col-hover')); const free = [...g.querySelectorAll(`[data-col="${c}"]`)].filter((x, rr) => s.board[rr][c] === null).pop(); free?.classList.add('preview'); };
      b.onmouseleave = () => g.querySelectorAll('.col-hover, .preview').forEach(x => x.classList.remove('col-hover', 'preview'));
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
      const cell = el('button', 'sq ' + ((r + c) % 2 ? 'dark' : 'light')); cell.dataset.id = id;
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
    const mine = myTurn();
    const { table, center, seats } = cardTable(s, {
      glow: { r: '#ef476f', j: '#f4b400', v: '#06b67f', b: '#2d7ff9' }[s.color],
      seatExtra: (seat, p) => { if (s.counts[p] === 1) seat.append(el('div', 'seat-tag', '🔔 1 carte !')); },
    });
    table.dataset.game = 'couleurs';
    // Pioche (infinie)
    const deck = el('button', 'ucard back deck');
    deck.append(el('span', 'deck-inf', '∞'));
    deck.title = 'Piocher une carte';
    deck.disabled = !mine || s.drawn !== null;
    if (mine && !s.playable.length && s.drawn === null) { deck.classList.add('must'); deck.append(el('span', 'must-arrow', 'Pioche !')); }
    deck.onclick = () => { FX.play('click'); socket.emit('move', { type: 'draw' }); };
    // Défausse : les dernières cartes légèrement en vrac
    const pile = el('div', 'discard');
    s.pile.forEach((c, i) => {
      const d = uCard(c); d.classList.add('in-pile');
      d.style.transform = `rotate(${((c.id * 47) % 30) - 15}deg) translate(${((c.id * 13) % 9) - 4}px, ${((c.id * 7) % 9) - 4}px)`;
      if (i === s.pile.length - 1) d.classList.add('top');
      pile.append(d);
    });
    // Couleur demandée + sens du jeu
    const ring = el('div', 'dir-ring ' + (s.dir === 1 ? 'cw' : 'ccw'));
    ring.append(el('span', null, s.dir === 1 ? '↻' : '↺'));
    const chip = el('div', 'color-chip c-' + s.color); chip.title = 'Couleur demandée';
    ring.append(chip);
    center.append(deck, pile, ring);

    // Message d'aide
    const COL = { r: 'rouge', j: 'jaune', v: 'verte', b: 'bleue' };
    let help = '';
    if (room.status !== 'playing') help = '';
    else if (mine && s.drawn !== null) help = '🃏 Tu peux poser la carte piochée… ou passer.';
    else if (mine && !s.playable.length) help = '😬 Aucune carte jouable : touche la pioche !';
    else if (mine) help = `👉 Pose une carte ${COL[s.color]} ou un ${({ sens: '⇄', passe: '⊘', joker: '★' })[s.top.v] || s.top.v}`;
    else help = `${room.players[s.turn]?.name} réfléchit…`;
    const helpEl = el('div', 'table-help' + (mine ? ' mine' : ''), help);

    // Ma main en éventail
    const handBox = el('div', 'hand fan' + (mine ? ' active' : ''));
    handBox.id = 'myHand';
    const order = { r: 0, j: 1, v: 2, b: 3, w: 4 };
    const cards = [...s.hand].sort((a, b) => order[a.c] - order[b.c] || a.v.localeCompare(b.v, 'fr', { numeric: true }));
    const n = cards.length, spread = Math.min(5, 50 / Math.max(n, 1));
    requestAnimationFrame(() => fitHand(handBox));
    cards.forEach((c, i) => {
      const ok = s.playable.includes(c.id);
      const b = uCard(c, 'button');
      const off = i - (n - 1) / 2;
      b.style.setProperty('--rot', `${off * spread}deg`);
      b.style.setProperty('--lift', `${Math.abs(off) * Math.abs(off) * 0.6}px`);
      b.classList.toggle('ok', ok); b.disabled = !ok;
      if (c.id === s.drawn) b.classList.add('drawn');
      if (prevCouleursHand && !prevCouleursHand.has(c.id)) b.classList.add('new');
      b.onclick = () => {
        if (c.c !== 'w') { FX.play('click'); return socket.emit('move', { type: 'play', id: c.id }); }
        picker.classList.remove('hidden'); picker.dataset.id = c.id;
      };
      handBox.append(b);
    });
    prevCouleursHand = new Set(s.hand.map(c => c.id));
    const picker = el('div', 'picker hidden');
    picker.append(el('div', null, 'Choisis une couleur :'));
    const row = el('div', 'row');
    for (const [k, nm] of [['r', 'Rouge'], ['j', 'Jaune'], ['v', 'Vert'], ['b', 'Bleu']]) {
      const b = el('button', 'pick c-' + k, nm);
      b.onclick = () => { FX.play('click'); socket.emit('move', { type: 'play', id: +picker.dataset.id, color: k }); picker.classList.add('hidden'); };
      row.append(b);
    }
    picker.append(row);
    const acts = el('div', 'row');
    if (mine && s.drawn !== null) { const pass = el('button', 'btn ghost', 'Passer mon tour'); pass.onclick = () => socket.emit('move', { type: 'pass' }); acts.append(pass); }
    const wrap = el('div', 'cards-game');
    wrap.append(table, helpEl, picker);
    if (myIdx() !== -1) wrap.append(el('div', 'hand-label', `Ta main · ${n} carte${n > 1 ? 's' : ''}`), handBox, acts);
    board.append(wrap);
  },

  menteur(board, s) {
    const mi = myIdx();
    const sel = (selected.menteur ||= new Set());
    for (const id of [...sel]) if (!s.hand.some(c => c.id === id)) sel.delete(id);
    const { table, center } = cardTable(s, {
      glow: s.pending ? '#ff5d73' : '#ffc83d',
      seatExtra: (seat, p) => {
        if (s.pending?.p === p) seat.append(el('div', 'claim', `${s.pending.count} × ${RANK_NAMES[s.pending.rank]} ?`));
        if (s.counts[p] === 0) seat.append(el('div', 'seat-tag', '🏁 plus de cartes !'));
      },
    });
    table.dataset.game = 'menteur';
    const pile = el('div', 'pile');
    for (let i = 0; i < Math.min(s.pileCount, 8); i++) {
      const c = el('div', 'pcard back'); c.style.transform = `translate(${(i * 37 % 11) - 5}px, ${-i * 2}px) rotate(${(i * 53 % 24) - 12}deg)`; pile.append(c);
    }
    if (!s.pileCount) pile.classList.add('empty');
    pile.append(el('div', 'pile-count', s.pileCount ? `${s.pileCount} carte${s.pileCount > 1 ? 's' : ''}` : 'Tas vide'));
    const ask = el('div', 'ask');
    ask.append(el('div', 'ask-label', 'À annoncer'), el('div', 'ask-rank', RANK_NAMES[s.rank]));
    center.append(pile, ask);

    const wrap = el('div', 'cards-game');
    wrap.append(table);
    // Accusation
    if (s.pending && room.status === 'playing') {
      const pd = el('div', 'pending');
      const who = room.players[s.pending.p]?.name;
      pd.append(el('div', null, `${who} dit avoir posé ${s.pending.count} × ${RANK_NAMES[s.pending.rank]}${s.pending.lastCards ? ' — ses dernières cartes !' : ''}`));
      const row = el('div', 'row');
      if (mi !== -1 && mi !== s.pending.p) {
        const liar = el('button', 'btn liar', '🤥 Menteur !'); liar.onclick = () => socket.emit('move', { type: 'challenge' }); row.append(liar);
      }
      if (s.pending.lastCards && myTurn()) {
        const ok = el('button', 'btn ghost', '😇 Je te crois'); ok.onclick = () => socket.emit('move', { type: 'accept' }); row.append(ok);
      }
      pd.append(row); wrap.append(pd);
    }
    // Résultat de la dernière accusation
    if (s.reveal) {
      const rv = el('div', 'reveal ' + (s.reveal.liar ? 'lie' : 'truth'));
      rv.append(el('div', 'stamp', s.reveal.liar ? 'MENSONGE !' : 'VRAI !'));
      rv.append(el('div', null, `${room.players[s.reveal.target]?.name} avait annoncé ${s.reveal.cards.length} × ${RANK_NAMES[s.reveal.rank]} — ${room.players[s.reveal.loser]?.name} ramasse ${s.reveal.taken} carte${s.reveal.taken > 1 ? 's' : ''}.`));
      const cs = el('div', 'row');
      s.reveal.cards.forEach((c, i) => { const pc = pCard(c, c.r !== s.reveal.rank ? 'bad' : 'good'); pc.classList.add('flip-in'); pc.style.animationDelay = `${i * 0.12}s`; cs.append(pc); });
      rv.append(cs);
      wrap.append(rv);
    }
    const mine = myTurn() && !s.pending?.lastCards;
    wrap.append(el('div', 'table-help' + (mine ? ' mine' : ''), mine ? `👉 À toi : pose 1 à 4 cartes en annonçant « ${RANK_NAMES[s.rank]} » (tu peux bluffer 😏)` : room.status === 'playing' ? `${room.players[s.turn]?.name} doit annoncer « ${RANK_NAMES[s.rank]} »…` : ''));
    if (mi !== -1) {
      const cards = [...s.hand].sort((a, b) => a.r - b.r || a.s.localeCompare(b.s));
      const n = cards.length, many = n > 10, spread = many ? 0 : Math.min(4, 44 / Math.max(n, 1));
      // Beaucoup de cartes : deux rangées faciles à toucher plutôt qu'un éventail trop serré
      const handBox = el('div', 'hand ' + (many ? 'rows' : 'fan') + (mine ? ' active' : ''));
      handBox.id = 'myHand';
      if (!many) requestAnimationFrame(() => fitHand(handBox));
      cards.forEach((c, i) => {
        const b = pCard(c, sel.has(c.id) ? 'sel' : '', 'button');
        const off = i - (n - 1) / 2;
        b.style.setProperty('--rot', `${off * spread}deg`);
        b.style.setProperty('--lift', `${Math.abs(off) * Math.abs(off) * 0.4}px`);
        if (c.r === s.rank) b.classList.add('match');
        b.disabled = !mine;
        b.onclick = () => { FX.play('click'); if (sel.has(c.id)) sel.delete(c.id); else if (sel.size < 4) sel.add(c.id); else toast('4 cartes maximum'); renderRoom(); };
        handBox.append(b);
      });
      wrap.append(el('div', 'hand-label', `Ta main · ${n} carte${n > 1 ? 's' : ''}`), handBox);
      if (mine) {
        const play = el('button', 'btn big-action', sel.size ? `Poser ${sel.size} carte${sel.size > 1 ? 's' : ''} en annonçant « ${RANK_NAMES[s.rank]} »` : 'Sélectionne 1 à 4 cartes');
        play.disabled = !sel.size;
        play.onclick = () => { socket.emit('move', { type: 'play', ids: [...sel] }); sel.clear(); };
        wrap.append(play);
      }
    }
    board.append(wrap);
  },

  pipopipette(board, s) {
    const n = s.n, size = 2 * n + 1;
    const wrap = el('div'); wrap.style.display = 'flex'; wrap.style.flexDirection = 'column'; wrap.style.alignItems = 'center'; wrap.style.gap = '10px';
    const g = el('div', 'dots' + (myTurn() ? ' my-turn' : ''));
    g.style.setProperty('--me', colorOf(myIdx()));
    g.style.gridTemplateColumns = Array.from({ length: size }, (_, i) => (i % 2 ? 'var(--g)' : '12px')).join(' ');
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const r = y >> 1, c = x >> 1;
      if (y % 2 === 0 && x % 2 === 0) g.append(el('div', 'd'));
      else if (y % 2 === 0) g.append(line('h', r, c, s.h[r][c]));
      else if (x % 2 === 0) g.append(line('v', r, c, s.v[r][c]));
      else {
        const owner = s.boxes[r][c];
        const b = el('div', 'box', owner === null ? '' : room.players[owner]?.name[0].toUpperCase() || ''); b.dataset.rc = `${r}-${c}`;
        if (owner !== null) b.style.background = colorOf(owner) + '55';
        g.append(b);
      }
    }
    function line(kind, r, c, v) {
      const b = el('button', kind); b.dataset.rc = `${r}-${c}`;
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
    if (!pool.anim.sounded) { pool.anim.sounded = true; FX.play('hit'); }
    const prevI = pool.anim.lastI ?? 0;
    for (let k = 0; k < s.balls.length; k++) if (f[i][2 * k] === -1 && f[prevI][2 * k] !== -1) FX.play('pocket');
    pool.anim.lastI = i;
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

// ================== TABLE DES JEUX DE CARTES ==================
let prevCouleursHand = null;
// Les autres joueurs sont assis autour du tapis, dans l'ordre du jeu ; moi en bas.
function cardTable(s, { glow, seatExtra } = {}) {
  const n = room.players.length, me = myIdx();
  const table = el('div', 'ctable');
  const felt = el('div', 'felt');
  if (glow) felt.style.setProperty('--glow', glow);
  const center = el('div', 'table-center');
  felt.append(center);
  table.append(felt);
  const base = me === -1 ? 0 : me;
  const others = [];
  for (let k = 1; k < n; k++) others.push((base + k) % n);
  if (me === -1) others.unshift(0); // spectateur : tout le monde autour
  const seats = {};
  others.forEach((p, k) => {
    const ang = Math.PI + ((k + 1) * Math.PI) / (others.length + 1);
    const seat = makeSeat(s, p);
    seat.style.left = `${50 + 45 * Math.cos(ang)}%`;
    seat.style.top = `${52 + 46 * Math.sin(ang)}%`;
    seatExtra?.(seat, p);
    table.append(seat); seats[p] = seat;
  });
  if (me !== -1) {
    const mySeat = makeSeat(s, me); mySeat.classList.add('me');
    seatExtra?.(mySeat, me);
    table.append(mySeat); seats[me] = mySeat;
  }
  return { table, center, seats };
}
function makeSeat(s, p) {
  const pl = room.players[p];
  const seat = el('div', 'seat'); seat.dataset.p = p;
  if (room.status === 'playing' && s.turn === p) seat.classList.add('turn');
  if (room.status === 'over' && s.winner === p) seat.classList.add('winner');
  const av = avatarEl(pl, pl?.color); if (pl?.bot) av.textContent = '🤖';
  av.classList.add('seat-av');
  const name = el('div', 'seat-name', pl?.name || '?');
  const fan = el('div', 'seat-fan');
  const cnt = s.counts?.[p] ?? 0;
  for (let i = 0; i < Math.min(cnt, 8); i++) {
    const b = el('i', 'mini-back'); b.style.setProperty('--i', i - (Math.min(cnt, 8) - 1) / 2); fan.append(b);
  }
  fan.append(el('span', 'seat-count', cnt));
  seat.append(av, name, fan);
  if (room.status === 'playing' && s.turn === p) seat.append(el('div', 'seat-turn', p === myIdx() ? 'À toi !' : 'Son tour'));
  return seat;
}
const seatEl = p => document.querySelector(`.seat[data-p="${p}"]`);
const handOrSeat = p => (p === myIdx() ? document.getElementById('myHand') || seatEl(p) : seatEl(p));

// ================== ANIMATIONS APRÈS AFFICHAGE ==================
const ANIM = {
  couleurs(prev, s) {
    if (!prev || prev.seq === s.seq) return;
    let t = 0;
    for (const e of s.events) {
      if (e.type === 'play') {
        const top = document.querySelector('.discard .top');
        if (top) top.style.opacity = '0';
        const a = FX.fly(handOrSeat(e.p), top || document.querySelector('.discard'), () => uCard(e.card), { rotate: ((e.card.id * 47) % 30) - 15, dur: 420 });
        FX.play('card');
        if (a) a.finished.then(() => { if (top) { top.style.opacity = ''; FX.pop(top); } }).catch(() => {});
        else if (top) top.style.opacity = '';
        if (e.color) setTimeout(() => { FX.pop(document.querySelector('.color-chip')); FX.bubble(document.querySelector('.color-chip'), { r: 'Rouge !', j: 'Jaune !', v: 'Vert !', b: 'Bleu !' }[e.color], 'c-' + e.color); }, 450);
        t = 450;
      } else if (e.type === 'draw') {
        const target = handOrSeat(e.p);
        for (let i = 0; i < e.n; i++) FX.fly(document.querySelector('.deck'), target, () => el('div', 'ucard back fly-back'), { delay: t + i * 140, dur: 380, scaleFrom: 0.9 });
        setTimeout(() => FX.play(e.penalty ? 'penalty' : 'draw'), t);
        if (e.penalty) setTimeout(() => {
          FX.bubble(seatEl(e.p), `+${e.n} 😱`, 'bad'); FX.shake(seatEl(e.p));
          if (e.p === myIdx()) { FX.banner(`+${e.n} cartes pour toi ! 😱`, 'bad', 1100); FX.vibrate([60, 40, 60]); }
        }, t + 100);
        else if (e.p !== myIdx()) setTimeout(() => FX.bubble(seatEl(e.p), 'pioche…'), t);
        t += 200 + e.n * 140;
      } else if (e.type === 'skip') {
        setTimeout(() => FX.bubble(seatEl(e.p), '⊘ passe son tour', 'bad'), t);
      } else if (e.type === 'reverse') {
        setTimeout(() => { FX.bubble(document.querySelector('.dir-ring'), '⇄ Sens inversé !'); FX.pop(document.querySelector('.dir-ring')); }, t);
      } else if (e.type === 'pass') {
        if (e.p !== myIdx()) setTimeout(() => FX.bubble(seatEl(e.p), 'passe'), t);
      } else if (e.type === 'last') {
        setTimeout(() => { FX.bubble(seatEl(e.p), '🔔 Plus qu’une carte !', 'gold'); FX.play('turn'); }, t + 200);
      }
    }
  },
  menteur(prev, s) {
    if (!prev || prev.seq === s.seq) return;
    for (const e of s.events) {
      if (e.type === 'play') {
        for (let i = 0; i < e.n; i++) FX.fly(handOrSeat(e.p), document.querySelector('.pile'), () => el('div', 'pcard back fly-back'), { delay: i * 120, dur: 400, rotate: (i * 37 % 24) - 12 });
        FX.play('card');
        if (e.p !== myIdx()) FX.bubble(seatEl(e.p), `${e.n} × ${RANK_NAMES[e.rank]} !`);
      } else if (e.type === 'challenge') {
        FX.banner(e.liar ? '🤥 MENTEUR !' : '😇 Il disait vrai !', e.liar ? 'bad' : 'good', 1300);
        FX.play(e.liar ? 'liar' : 'truth');
        FX.bubble(seatEl(e.by), '« Menteur ! »', 'bad');
        const k = Math.min(e.taken, 8);
        for (let i = 0; i < k; i++) FX.fly(document.querySelector('.pile') || document.querySelector('.table-center'), handOrSeat(e.loser), () => el('div', 'pcard back fly-back'), { delay: 900 + i * 90, dur: 420 });
        setTimeout(() => { FX.bubble(seatEl(e.loser), `+${e.taken} carte${e.taken > 1 ? 's' : ''}`, 'bad'); FX.shake(seatEl(e.loser)); if (e.loser === myIdx()) FX.vibrate([60, 40, 60]); }, 1000);
      }
    }
  },
  morpion(prev, s) {
    if (!prev) return;
    s.board.forEach((v, i) => { if (v !== null && prev.board[i] === null) { const c = document.querySelectorAll('.ttt button')[i]; c?.classList.add('new'); FX.play('place'); } });
  },
  puissance4(prev, s) {
    if (!prev || !s.last || JSON.stringify(prev.last) === JSON.stringify(s.last)) return;
    const [r, c] = s.last;
    const cell = document.querySelectorAll('.c4 .cell')[r * 7 + c];
    if (!cell) return;
    const h = cell.getBoundingClientRect().height + 6;
    cell.animate([{ transform: `translateY(${-(r + 1) * h}px)` }, { transform: 'translateY(0)', offset: 0.7 }, { transform: 'translateY(-12px)', offset: 0.85 }, { transform: 'translateY(0)' }],
      { duration: 260 + r * 70, easing: 'ease-in' }).finished.then(() => FX.play('place')).catch(() => {});
  },
  pipopipette(prev, s) {
    if (!prev) return;
    let closed = false;
    for (const k of ['h', 'v']) s[k].forEach((row, r) => row.forEach((v, c) => {
      if (v !== null && prev[k][r][c] === null) document.querySelector(`.dots .${k}[data-rc="${r}-${c}"]`)?.classList.add('new');
    }));
    s.boxes.forEach((row, r) => row.forEach((v, c) => {
      if (v !== null && prev.boxes[r][c] === null) { const b = document.querySelector(`.dots .box[data-rc="${r}-${c}"]`); b?.classList.add('new'); closed = true; }
    }));
    FX.play(closed ? 'capture' : 'place');
  },
  dames(prev, s) {
    if (!prev || !s.last || JSON.stringify(prev.last) === JSON.stringify(s.last)) return;
    const sq = id => document.querySelector(`.checkers .sq[data-id="${id}"]`);
    const path = [s.last.from, ...s.last.path];
    const dest = sq(path[path.length - 1]), piece = dest?.querySelector('.piece');
    if (!piece) return;
    const r0 = dest.getBoundingClientRect();
    const frames = path.map(id => { const r = sq(id).getBoundingClientRect(); return { transform: `translate(${r.left - r0.left}px, ${r.top - r0.top}px) scale(1.15)` }; });
    frames[frames.length - 1].transform = 'translate(0, 0) scale(1)';
    piece.style.zIndex = 5;
    piece.animate(frames, { duration: 260 * (path.length - 1) + 120, easing: 'ease-in-out' });
    // pièces prises : elles s'effacent
    s.last.cap.forEach((id, i) => {
      const cell = sq(id); if (!cell) return;
      const ghost = el('div', 'piece ghost ' + (prev.board[Math.floor(id / 10)][id % 10]?.p === 0 ? 'white' : 'black'));
      cell.append(ghost);
      ghost.animate([{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(.2) rotate(90deg)' }], { duration: 300, delay: 260 * (i + 1), fill: 'forwards' });
    });
    FX.play(s.last.cap.length ? 'capture' : 'place');
  },
};

// ================== EFFETS DE TOUR ET DE FIN DE PARTIE ==================
function roomEffects(prev, r) {
  const sameRoom = prev && prev.code === r.code;
  const me = r.players.findIndex(p => p.id === socket.id);
  const turnNow = r.status === 'playing' && r.state?.turn === me;
  const turnBefore = sameRoom && prev.status === 'playing' && prev.state?.turn === me;
  document.title = turnNow ? '🔔 À toi ! · Partiz' : 'Partiz — mini-jeux entre potes';
  if (turnNow && !turnBefore) {
    FX.play('turn'); FX.banner('🎯 À toi de jouer !', 'turn', 1000);
    FX.vibrate(80);
  }
  if (!turnNow && turnBefore) FX.clearBanners('turn');
  if (sameRoom && prev.status === 'playing' && r.status === 'over') {
    const s = r.state;
    setTimeout(() => {
      if (s.draw) { FX.banner('🤝 Match nul !', 'good', 1800); FX.play('truth'); }
      else if (s.winner === me) { FX.banner('🏆 Victoire !', 'win', 2000); FX.play('win'); FX.confetti(); FX.vibrate([80, 60, 160]); }
      else if (me !== -1) { FX.banner('😢 Perdu…', 'bad', 1600); FX.play('lose'); }
      else FX.banner(`🏆 ${r.players[s.winner]?.name} gagne !`, 'good', 1600);
    }, r.game.id === 'billard' && s.shot ? (s.shot.frames.length / 100) * 1000 : 700);
  }
  if (sameRoom && prev.state && r.state && ANIM[r.game.id]) {
    try { ANIM[r.game.id](prev.state, r.state); } catch (e) { console.error(e); }
  }
}

// ---------- Bouton son ----------
(() => {
  const b = $('muteBtn');
  const upd = () => { b.textContent = FX.isMuted() ? '🔇' : '🔊'; b.title = FX.isMuted() ? 'Activer le son' : 'Couper le son'; };
  b.onclick = () => { FX.setMuted(!FX.isMuted()); upd(); if (!FX.isMuted()) FX.play('turn'); };
  upd();
})();

// Ajuste le chevauchement des cartes à la largeur réellement disponible ;
// si même serrées elles ne tiennent pas, la main passe sur plusieurs rangées.
function fitHand(hand) {
  const cards = hand.children, n = cards.length;
  if (!n || !hand.isConnected) return;
  const w = cards[0].offsetWidth, avail = hand.parentElement.clientWidth - 28;
  const overlap = Math.min(4, (avail - n * w) / Math.max(n - 1, 1));
  if (overlap < -w + 18) { hand.classList.remove('fan'); hand.classList.add('rows'); hand.style.setProperty('--overlap', '0px'); [...cards].forEach(c => { c.style.setProperty('--rot', '0deg'); c.style.setProperty('--lift', '0px'); }); return; }
  hand.style.setProperty('--overlap', `${overlap}px`);
}
