const socket = io();
const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

let room = null;
let prevRoom = null;
let games = [];
const selected = {};
let stats = { online: 0, waiting: {} };

// ---------- Pseudo ----------
const saved = (() => { try { return localStorage.getItem('partiz-name'); } catch { return null; } })();
if (saved) $('name').value = saved;
function sendName() {
  const n = $('name').value.trim();
  if (n) { socket.emit('setName', n); try { localStorage.setItem('partiz-name', n); } catch {} }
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
socket.on('stats', s => { stats = s; $('online').textContent = s.online; renderGames(); });

function renderGames() {
  const box = $('gameList'); box.innerHTML = '';
  for (const g of games) {
    const card = el('div', 'card');
    card.append(el('div', 'emoji', g.emoji), el('h3', null, g.name));
    const w = stats.waiting[g.id] || 0;
    const range = g.minPlayers === g.maxPlayers ? g.maxPlayers : `${g.minPlayers} à ${g.maxPlayers}`;
    card.append(el('div', 'meta', (g.tagline ? g.tagline + ' · ' : '') + (w ? `${w} en attente` : `${range} joueurs`)));
    const row = el('div', 'row');
    const quick = el('button', 'btn small', '⚡ Partie rapide');
    quick.onclick = () => { sendName(); socket.emit('quick', g.id); };
    const priv = el('button', 'btn ghost small', '🔒 Avec un pote');
    priv.onclick = () => { sendName(); socket.emit('create', { gameId: g.id, isPublic: false }); };
    row.append(quick, priv); card.append(row); box.append(card);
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

socket.on('room', r => {
  if (!room || room.code !== r.code) window.scrollTo(0, 0);
  prevRoom = room; room = r;
  $('home').classList.add('hidden'); $('room').classList.remove('hidden');
  history.replaceState(null, '', `/?salon=${r.code}`);
  $('roomGame').textContent = `${r.game.emoji} ${r.game.name}`;
  $('roomCode').textContent = r.code;
  renderRoom();
});

function me() { return room.players.findIndex(p => p.id === socket.id); }
function myTurn() { return room.status === 'playing' && room.state.turn === me(); }

function renderRoom() {
  // Joueurs
  const box = $('players'); box.innerHTML = '';
  const slots = room.status === 'waiting' ? room.game.maxPlayers : room.players.length;
  for (let i = 0; i < slots; i++) {
    const p = room.players[i];
    if (!p) { box.append(el('div', 'player empty', 'Place libre…')); continue; }
    const d = el('div', 'player'); d.dataset.id = p.id;
    if (room.status === 'playing' && room.state.turn === i) d.classList.add('turn');
    const av = el('div', 'avatar', p.name[0].toUpperCase()); av.style.background = p.color;
    const info = el('div'); info.style.minWidth = 0;
    info.append(el('div', 'pname', p.name + (p.id === socket.id ? ' (toi)' : '')),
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
  if (room.status === 'waiting') {
    status = room.forfeit ? `${room.forfeit} est parti. ` : '';
    if (canStart) status += host ? `${n} joueurs prêts — lance la partie quand tu veux !` : `En attente que ${room.players[0].name} lance la partie…`;
    else status += `Partage le code ${room.code} pour inviter des potes !`;
  }
  else if (room.status === 'playing') status = myTurn() ? '👉 À toi de jouer !' : `Au tour de ${room.players[room.state.turn].name}…`;
  else status = room.state.draw ? '🤝 Match nul !' : room.state.winner === me() ? '🏆 Tu as gagné !' : `😢 ${room.players[room.state.winner].name} a gagné.`;
  $('status').textContent = status;

  const rb = $('rematchBtn');
  rb.classList.toggle('hidden', room.status !== 'over');
  const iWant = room.players[me()]?.rematch;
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
    const N = 10, mine = me(), flip = mine === 1;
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
    const mi = me();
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
