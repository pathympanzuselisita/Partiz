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

function iWon(s) { return (s.winners || [s.winner]).includes(myIdx()); }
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
    if (room.game.teams) { d.classList.add('team-' + 'ab'[i % 2]); nameRow.prepend(el('span', 'team-tag team-' + 'ab'[i % 2], 'AB'[i % 2])); }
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
  else if (STATUS[g.id] && room.status !== 'waiting') status = STATUS[g.id](room.state);
  else if (room.status === 'playing') status = myTurn() ? '👉 À toi de jouer !' : `Au tour de ${room.players[room.state.turn].name}…`;
  else status = room.state.draw ? '🤝 Match nul !' : iWon(room.state) ? (room.state.winners?.length > 1 ? '🏆 Ton équipe a gagné !' : '🏆 Tu as gagné !') : `😢 ${(room.state.winners || [room.state.winner]).map(i => room.players[i]?.name).join(' et ')} ${room.state.winners?.length > 1 ? 'ont' : 'a'} gagné.`;
  if (room.spectating) status = `👀 Tu regardes la partie — tu joueras dès qu'une place se libère.` + (room.status === 'playing' && room.players[room.state.turn] ? ` (au tour de ${room.players[room.state.turn].name})` : '');
  $('status').textContent = status;
  $('status').classList.toggle('myturn', myTurn() || !!room.state?.toAct);
  $('players').classList.toggle('hidden', ['couleurs', 'menteur', 'loupgarou'].includes(g.id) && room.status !== 'waiting');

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
  if (!room.state || room.status === 'waiting') { if (SETTINGS[room.game.id]) SETTINGS[room.game.id](board); else board.append(el('div', 'score', '⏳')); return; }
  RENDER[room.game.id](board, room.state);
}

const colorOf = p => room.players[p]?.color || ['#ff5d73', '#3fa7ff'][p] || '#888';

const STATUS = {};
const SETTINGS = {};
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
    const mine = myTurn();
    const touch = matchMedia('(pointer: coarse)').matches;

    // Commandes : jauge, visée fine, effet, tir
    const hud = el('div', 'pool-hud' + (mine ? '' : ' hidden'));
    const meter = el('div', 'power-meter'); const fill = el('div', 'fill'); const ptxt = el('span');
    meter.append(fill, ptxt); meter.title = 'Puissance (glisse sur la table, ou flèches ↑ ↓)';
    pool.meter = { fill, ptxt };
    const fine = el('div', 'fine-aim');
    const mkFine = (txt, d) => {
      const b = el('button', 'icon-btn', txt); b.title = 'Visée précise';
      let t; const stop = () => clearInterval(t);
      b.onpointerdown = e => { e.preventDefault(); pool.aim += d; sendAim(); t = setInterval(() => { pool.aim += d; sendAim(); }, 35); };
      b.onpointerup = b.onpointerleave = b.onpointercancel = stop;
      return b;
    };
    fine.append(mkFine('◀', -0.0025), mkFine('▶', 0.0025));
    const spinBall = el('button', 'spin-ball'); spinBall.title = 'Effet : touche le haut (coulé) ou le bas (rétro) de la bille';
    const spinDot = el('i', 'spin-dot'); spinBall.append(spinDot);
    const spinTxt = el('span', 'spin-txt');
    const updSpin = () => { spinDot.style.top = `${50 - pool.spin * 32}%`; spinTxt.textContent = pool.spin > 0 ? 'Coulé ⬆' : pool.spin < 0 ? 'Rétro ⬇' : 'Sans effet'; };
    spinBall.onclick = e => {
      const r = spinBall.getBoundingClientRect(), v = -((e.clientY - r.top) / r.height - 0.5) * 2;
      pool.spin = Math.abs(v) < 0.25 ? 0 : Math.max(-1, Math.min(1, Math.round(v * 2) / 2));
      updSpin(); sendAim(); FX.play('click');
    };
    updSpin();
    const spinBox = el('div', 'spin-box'); spinBox.append(spinBall, spinTxt);
    const pw = el('input'); pw.type = 'range'; pw.min = 5; pw.max = 100; pw.value = Math.round(pool.basePower * 100); pw.className = 'power-range';
    pw.oninput = () => { pool.basePower = pool.power = pw.value / 100; sendAim(); };
    const shoot = el('button', 'btn shoot-btn', '🎯 Tirer'); shoot.onclick = () => poolShoot(pool.basePower);
    const pwBox = el('div', 'pw-box'); pwBox.append(meter, pw);
    hud.append(fine, pwBox, spinBox, shoot);

    const tip = el('div', 'pool-tip');
    if (mine && s.ballInHand && s.broke) tip.textContent = '✋ Bille en main : fais glisser la blanche où tu veux, puis tire.';
    else if (mine && !s.broke) tip.textContent = '💥 Casse ! Place la blanche derrière la ligne si tu veux, puis tire fort.';
    else if (mine) tip.textContent = touch ? '👆 Tire ton doigt vers l’arrière comme un lance-pierre, relâche pour tirer. Touche une bille pour viser dessus.' : '🖱️ Vise avec la souris · clique et recule pour doser la puissance · relâche pour tirer';
    const info = el('div', 'pool-info', mine && !s.broke ? '' : s.msg || '');

    // Groupes (par équipe en 2v2) et billes restantes
    const groups = el('div', 'pool-groups');
    const n = room.players.length, teams = n > 2;
    for (let t = 0; t < 2; t++) {
      const members = room.players.map((pl, i) => [pl, i]).filter(([, i]) => i % 2 === t);
      if (!members.length) continue;
      const g = s.groups[t];
      const line = el('div', 'grp' + (members.some(([, i]) => i === s.turn) ? ' active' : ''));
      if (teams) line.append(el('span', 'team-tag team-' + 'ab'[t], 'Équipe ' + 'AB'[t]));
      members.forEach(([pl, i], k) => {
        const nm = el('b', i === s.turn && room.status === 'playing' ? 'cur' : null, pl.name); nm.style.color = pl.color; line.append(nm);
        if (k < members.length - 1) line.append(document.createTextNode(' & '));
      });
      line.append(document.createTextNode(g ? ` · ${g} ` : ' · pas encore de groupe'));
      if (g) s.balls.filter(b => !b.in && (g === 'pleines' ? b.n >= 1 && b.n <= 7 : b.n >= 9)).forEach(b => {
        const m = el('span', 'mini' + (b.n > 8 ? ' stripe' : ''), b.n); m.style.setProperty('--c', BALL_COLORS[b.n > 8 ? b.n - 8 : b.n]); line.append(m);
      });
      if (g && !s.balls.some(b => !b.in && (g === 'pleines' ? b.n >= 1 && b.n <= 7 : b.n >= 9))) line.append(el('span', 'eight-tag', '→ la noire !'));
      groups.append(line);
    }
    wrap.append(cv, hud, tip, info, groups);
    board.append(wrap);

    // Nouvelle animation ?
    if (s.shot && s.shot.id !== pool.lastShot) {
      if (pool.lastShot !== null || prevRoom?.state?.shot !== undefined) pool.anim = { frames: s.shot.frames, start: performance.now(), power: s.shot.power, sounds: s.shot.sounds || [], si: 0 };
      pool.lastShot = s.shot.id;
    }
    if (!s.shot && pool.lastShot === null) pool.lastShot = 0;
    if (prevRoom?.state?.turn !== s.turn) pool.remote = null;
    pool.state = s; pool.ctx = cv.getContext('2d'); pool.cv = cv; pool.drag = null; pool.charge = null; pool.power = pool.basePower;

    const toWorld = e => {
      const r = cv.getBoundingClientRect();
      return { x: (e.clientX - r.left) * (cv.width / r.width) - POOL.RAIL, y: (e.clientY - r.top) * (cv.height / r.height) - POOL.RAIL };
    };
    cv.addEventListener('pointerdown', e => {
      if (!myTurn() || pool.anim) return;
      const w = toWorld(e), cue = s.balls[0];
      cv.setPointerCapture(e.pointerId);
      if (s.ballInHand && (cue.in || Math.hypot(w.x - cue.x, w.y - cue.y) < POOL.R * 3.5)) { pool.drag = w; return; }
      if (cue.in) return;
      pool.charge = { sx: w.x, sy: w.y, type: e.pointerType, moved: false };
      pool.power = 0;
    });
    cv.addEventListener('pointermove', e => {
      if (!myTurn() || pool.anim) return;
      const w = toWorld(e), cue = s.balls[0];
      if (pool.drag) { pool.drag = w; sendAim({ x: w.x, y: w.y }); return; }
      const c = pool.charge;
      if (c) {
        const dx = w.x - c.sx, dy = w.y - c.sy, d = Math.hypot(dx, dy);
        if (d > 8) c.moved = true;
        if (c.type === 'mouse') {
          // on recule la souris à l'opposé de la cible pour armer
          const back = -(dx * Math.cos(pool.aim) + dy * Math.sin(pool.aim));
          pool.power = Math.max(0, Math.min(1, back / 260));
        } else if (d > 10) {
          // lance-pierre : on tire vers l'arrière, la blanche part à l'opposé
          pool.aim = Math.atan2(-dy, -dx);
          pool.power = Math.max(0, Math.min(1, (d - 10) / 230));
        }
        sendAim();
      } else if (!cue.in && e.pointerType === 'mouse') { pool.aim = Math.atan2(w.y - cue.y, w.x - cue.x); sendAim(); }
    });
    const end = e => {
      if (pool.drag) { socket.emit('move', { type: 'place', x: pool.drag.x, y: pool.drag.y }); pool.drag = null; return; }
      const c = pool.charge; pool.charge = null;
      if (!c) return;
      if (pool.power >= 0.04 && c.moved) return poolShoot(pool.power);
      pool.power = pool.basePower;
      // simple toucher : viser à cet endroit
      if (!c.moved && c.type !== 'mouse' && e?.type === 'pointerup') { const w = toWorld(e), cue = s.balls[0]; pool.aim = Math.atan2(w.y - cue.y, w.x - cue.x); sendAim(); }
    };
    cv.addEventListener('pointerup', end);
    cv.addEventListener('pointercancel', () => { pool.charge = null; pool.power = pool.basePower; });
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
    ring.title = s.dir === 1 ? 'Sens des aiguilles d\u2019une montre' : 'Sens inverse';
    ring.insertAdjacentHTML('beforeend', `<svg class="ring-arrows" viewBox="0 0 100 100"><path d="M50 8 A42 42 0 0 1 92 50" /><path d="M50 92 A42 42 0 0 1 8 50" /><polygon points="92,62 82,46 100,46" /><polygon points="8,38 0,54 18,54" /></svg>`);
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
    const n = cards.length, spread = Math.min(innerWidth <= 600 ? 2.5 : 5, (innerWidth <= 600 ? 24 : 50) / Math.max(n, 1));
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
        lastPlayedRect = b.getBoundingClientRect();
        if (c.c !== 'w') { FX.play('click'); return socket.emit('move', { type: 'play', id: c.id }); }
        openColorPicker(c);
      };
      handBox.append(b);
    });
    prevCouleursHand = new Set(s.hand.map(c => c.id));
    const acts = el('div', 'row');
    if (mine && s.drawn !== null) { const pass = el('button', 'btn ghost', 'Passer mon tour'); pass.onclick = () => socket.emit('move', { type: 'pass' }); acts.append(pass); }
    const wrap = el('div', 'cards-game');
    wrap.append(table, helpEl);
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
  else {
    if (m.channel) { d.classList.add('chan'); d.append(el('span', 'chan-tag', m.channel)); }
    const b = el('b', null, m.name + ' :'); b.style.color = m.color || 'var(--accent)'; d.append(b, document.createTextNode(m.text));
  }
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
const pool = { aim: Math.PI, power: 0.6, basePower: 0.6, spin: 0, anim: null, lastShot: null, state: null, ctx: null, drag: null, charge: null, remote: null, lastSent: 0, meter: null };
RENDER.billard2 = RENDER.billard;

function poolShoot(power) {
  if (pool.anim || !myTurn()) return;
  pool.charge = null;
  socket.emit('move', { type: 'shoot', angle: pool.aim, power: Math.max(0.04, Math.min(1, power)), spin: pool.spin });
  pool.power = pool.basePower;
}
// La visée est envoyée aux autres joueurs (au plus ~15 fois par seconde)
function sendAim(extra = {}) {
  const now = performance.now();
  if (now - pool.lastSent < 66) return;
  pool.lastSent = now;
  socket.emit('aim', { angle: pool.aim, power: pool.power, spin: pool.spin, ...extra });
}
socket.on('aim', a => { pool.remote = { ...a, at: performance.now() }; });

// Clavier : ← → viser (Maj = plus vite), ↑ ↓ puissance, Espace tirer
document.addEventListener('keydown', e => {
  if (!room || !room.game.id.startsWith('billard') || !myTurn() || pool.anim) return;
  if (/INPUT|TEXTAREA/.test(document.activeElement?.tagName)) return;
  const k = e.key, step = e.shiftKey ? 0.03 : 0.004;
  if (k === 'ArrowLeft') pool.aim -= step;
  else if (k === 'ArrowRight') pool.aim += step;
  else if (k === 'ArrowUp') pool.basePower = pool.power = Math.min(1, pool.basePower + 0.05);
  else if (k === 'ArrowDown') pool.basePower = pool.power = Math.max(0.05, pool.basePower - 0.05);
  else if (k === ' ') poolShoot(pool.basePower);
  else return;
  e.preventDefault(); sendAim();
  const r = document.querySelector('.power-range'); if (r) r.value = Math.round(pool.basePower * 100);
});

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

// Distance jusqu'à la bande dans une direction
function toCushion(x, y, dx, dy) {
  const { W, H, R } = POOL;
  return Math.min(dx > 0 ? (W - R - x) / dx : dx < 0 ? (R - x) / dx : Infinity, dy > 0 ? (H - R - y) / dy : dy < 0 ? (R - y) / dy : Infinity);
}
function arrowLine(ctx, x1, y1, x2, y2, color, width = 2, dash = null) {
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash || []);
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); ctx.setLineDash([]);
  const a = Math.atan2(y2 - y1, x2 - x1);
  ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - 10 * Math.cos(a - 0.4), y2 - 10 * Math.sin(a - 0.4)); ctx.lineTo(x2 - 10 * Math.cos(a + 0.4), y2 - 10 * Math.sin(a + 0.4)); ctx.fill();
}
// Guide de visée : trajet de la blanche (avec un rebond), bille fantôme, direction de la bille touchée, trajet de la blanche après le choc
function drawGuide(ctx, pos, cue, angle, spin, alpha) {
  const { R } = POOL;
  const dx = Math.cos(angle), dy = Math.sin(angle);
  let t = Infinity, hit = null;
  for (const b of pos) {
    if (b.n === 0 || b.in) continue;
    const fx = cue.x - b.x, fy = cue.y - b.y, bq = fx * dx + fy * dy, c = fx * fx + fy * fy - 4 * R * R, disc = bq * bq - c;
    if (disc < 0) continue;
    const tt = -bq - Math.sqrt(disc);
    if (tt > 0 && tt < t) { t = tt; hit = b; }
  }
  const wall = toCushion(cue.x, cue.y, dx, dy);
  const white = `rgba(255,255,255,${0.75 * alpha})`;
  if (!hit || wall < t) {
    // rebond sur la bande
    const bx = cue.x + dx * wall, by = cue.y + dy * wall;
    ctx.strokeStyle = white; ctx.lineWidth = 2; ctx.setLineDash([8, 6]);
    ctx.beginPath(); ctx.moveTo(cue.x, cue.y); ctx.lineTo(bx, by); ctx.stroke();
    let rx = dx, ry = dy;
    if (bx <= R + 0.5 || bx >= POOL.W - R - 0.5) rx = -rx; else ry = -ry;
    const t2 = Math.min(toCushion(bx, by, rx, ry), 260);
    ctx.strokeStyle = `rgba(255,255,255,${0.35 * alpha})`;
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + rx * t2, by + ry * t2); ctx.stroke(); ctx.setLineDash([]);
    return;
  }
  const gx = cue.x + dx * t, gy = cue.y + dy * t;
  ctx.strokeStyle = white; ctx.lineWidth = 2; ctx.setLineDash([8, 6]);
  ctx.beginPath(); ctx.moveTo(cue.x, cue.y); ctx.lineTo(gx, gy); ctx.stroke(); ctx.setLineDash([]);
  ctx.beginPath(); ctx.arc(gx, gy, R, 0, 7); ctx.strokeStyle = `rgba(255,255,255,${0.9 * alpha})`; ctx.lineWidth = 2; ctx.stroke();
  // bille touchée
  const nx = (hit.x - gx) / (2 * R), ny = (hit.y - gy) / (2 * R);
  const ol = Math.min(toCushion(hit.x, hit.y, nx, ny), 320);
  arrowLine(ctx, hit.x, hit.y, hit.x + nx * Math.max(30, ol), hit.y + ny * Math.max(30, ol), `rgba(255,215,90,${0.9 * alpha})`, 2.5);
  // blanche après le choc : tangente + effet
  const dn = dx * nx + dy * ny;
  let vx = dx - dn * nx, vy = dy - dn * ny;
  vx += dx * spin * dn * 0.9; vy += dy * spin * dn * 0.9;
  const vl = Math.hypot(vx, vy);
  if (vl > 0.05) {
    const L = 40 + 110 * vl;
    ctx.strokeStyle = `rgba(160,220,255,${0.65 * alpha})`; ctx.lineWidth = 2; ctx.setLineDash([3, 5]);
    ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(gx + vx / vl * L, gy + vy / vl * L); ctx.stroke(); ctx.setLineDash([]);
  }
}
function drawCue(ctx, cue, angle, power, alpha, charging) {
  const back = POOL.R + 8 + power * 60, len = 380;
  const dx = Math.cos(angle), dy = Math.sin(angle);
  const x1 = cue.x - dx * back, y1 = cue.y - dy * back, x2 = cue.x - dx * (back + len), y2 = cue.y - dy * (back + len);
  ctx.save(); ctx.globalAlpha = alpha;
  const g = ctx.createLinearGradient(x1, y1, x2, y2);
  g.addColorStop(0, '#f4f1e6'); g.addColorStop(0.04, '#3a7bd5'); g.addColorStop(0.07, '#e8c48a'); g.addColorStop(0.7, '#b07a3c'); g.addColorStop(1, '#2b1a0c');
  ctx.strokeStyle = 'rgba(0,0,0,.3)'; ctx.lineWidth = 9; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x1 + 3, y1 + 5); ctx.lineTo(x2 + 3, y2 + 5); ctx.stroke();
  if (charging) { ctx.strokeStyle = `hsla(${120 - power * 120}, 90%, 55%, .55)`; ctx.lineWidth = 15; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
  ctx.strokeStyle = g; ctx.lineWidth = 7;
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  if (charging) {
    ctx.fillStyle = '#fff'; ctx.font = 'bold 18px system-ui'; ctx.textAlign = 'center';
    ctx.fillText(`${Math.round(power * 100)}%`, cue.x - dx * (back + 40) + dy * 22, cue.y - dy * (back + 40) - dx * 22);
  }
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
    if (!pool.anim.sounded) { pool.anim.sounded = true; FX.play('cue', pool.anim.power ?? 0.6); }
    // sons des chocs enregistrés par le serveur, joués au bon moment (3 au plus par image)
    const snd = pool.anim.sounds; let played = 0;
    while (pool.anim.si < snd.length && snd[pool.anim.si][0] <= i) {
      const [, kind, v] = snd[pool.anim.si++];
      if (played++ < 3) FX.play(['ball', 'cushion', 'drop'][kind], v);
    }
    pos = s.balls.map((b, k) => ({ n: b.n, x: f[i][2 * k], y: f[i][2 * k + 1], in: f[i][2 * k] === -1 }));
  }
  const remote = pool.remote && now - pool.remote.at < 4000 && room.status === 'playing' && !myTurn() && !pool.anim ? pool.remote : null;
  if (pool.drag) Object.assign(pos[0], { x: pool.drag.x, y: pool.drag.y, in: false });
  else if (remote && s.ballInHand && remote.x != null) Object.assign(pos[0], { x: remote.x, y: remote.y, in: false });

  // Jauge de puissance (HTML)
  if (pool.meter) {
    const p = pool.charge ? pool.power : pool.basePower;
    pool.meter.fill.style.width = `${Math.round(p * 100)}%`;
    pool.meter.fill.style.background = `hsl(${120 - p * 120}, 85%, 52%)`;
    pool.meter.ptxt.textContent = `Puissance ${Math.round(p * 100)}%`;
  }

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

  const cue = pos[0];
  const aiming = myTurn() && !pool.anim && !cue.in && !pool.drag && room.status === 'playing';
  if (aiming) drawGuide(ctx, pos, cue, pool.aim, pool.spin, 1);
  else if (remote && !cue.in && remote.angle != null) drawGuide(ctx, pos, cue, remote.angle, remote.spin || 0, 0.45);

  // Bille en main : anneau autour de la blanche
  if (s.ballInHand && !pool.anim && room.status === 'playing' && !cue.in && (myTurn() || remote)) {
    const bad = pool.drag && (pos.some(b => b.n !== 0 && !b.in && Math.hypot(b.x - cue.x, b.y - cue.y) < 2 * R + 0.5) || (!s.broke && cue.x > 250));
    ctx.strokeStyle = bad ? 'rgba(255,93,115,.9)' : `rgba(255,200,61,${0.5 + 0.4 * Math.sin(now / 200)})`;
    ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(cue.x, cue.y, R + 7, 0, 7); ctx.stroke();
    if (myTurn() && !pool.drag) { ctx.font = '18px system-ui'; ctx.textAlign = 'center'; ctx.fillText('✋', cue.x, cue.y - R - 12); }
  }
  for (const b of pos) if (!b.in) drawBall(ctx, b.n, b.x, b.y, R);
  // Queue
  if (aiming) drawCue(ctx, cue, pool.aim, pool.charge ? pool.power : pool.basePower, 1, !!pool.charge);
  else if (remote && !cue.in && remote.angle != null) drawCue(ctx, cue, remote.angle, remote.power ?? 0.5, 0.6, false);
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
  $('inviteFriendsBtn').classList.toggle('hidden', !me);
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
  av.onclick = () => openPgu(false);
  const txt = el('div', 'welcome-txt');
  txt.append(el('div', 'hello', `Salut ${me.name} !`));
  const lv = el('div', 'level-line'); lv.append(el('span', 'lvl big', `Niveau ${me.level}`), el('span', 'muted', `${me.wins} victoire${me.wins > 1 ? 's' : ''} · ${me.games} partie${me.games > 1 ? 's' : ''}`));
  txt.append(lv, xpBar(me, true));
  const btn = el('button', 'btn ghost small', '👤 Mon profil'); btn.onclick = () => openProfile(me.name);
  const fb = el('button', 'btn ghost small', '👥 Amis PGU'); fb.onclick = () => openFriends();
  const row = el('div', 'welcome-btns'); row.append(btn, fb);
  txt.append(row);
  w.append(av, txt);
}

// --- Connexion avec le profil PGU (Pathy's Gaming Universe) ---
// Le launcher PGU ouvre Partiz avec un badge signé dans l'adresse (#pgu=…), échangé ici contre une session Partiz.
let PGU_URL = 'https://pathysgaminguniverse.netlify.app';
const pguReady = apiCall('/api/pgu').then(c => { PGU_URL = c.url; }).catch(() => {});
const openPgu = async (connect = true) => { await pguReady; location.href = connect ? `${PGU_URL}/?connect=partiz` : PGU_URL; };
$('pguBtn').onclick = () => openPgu();
$('guestToggle').onclick = () => $('guestBox').classList.toggle('hidden');
async function pguLoginFromHash() {
  const m = /[#&]pgu=([A-Za-z0-9_\-.]+)/.exec(location.hash);
  if (!m) return false;
  history.replaceState(null, '', location.pathname + location.search); // le badge ne reste pas dans l'adresse
  try {
    const { token: t, user } = await apiCall('/api/pgu-login', { token: m[1] });
    setSession(t, user);
    toast(`Connecté avec ton profil PGU : salut ${user.name} ! 🎉`);
    return true;
  } catch (err) { $('authError').textContent = err.message; return false; }
}

// La photo se change sur le profil PGU (recopiée à la connexion suivante)

// --- Fiche profil ---
async function openProfile(name) {
  let p;
  try { p = await apiCall(`/api/profile/${encodeURIComponent(name)}`); } catch (err) { return toast(err.message); }
  const mine = me && me.id === p.id;
  const card = $('profileCard'); card.innerHTML = '';
  const close = el('button', 'close', '✕'); close.onclick = closeProfile;
  const av = avatarEl(p, undefined, 'avatar xxl');
  if (mine) { av.classList.add('clickable'); av.title = 'Changer ma photo'; av.onclick = () => openPgu(false); }
  const head = el('div', 'profile-head');
  head.append(av, el('h3', null, p.name), el('div', 'lvl big', `Niveau ${p.level}`));
  if (mine) { const ch = el('button', 'link', '📷 Changer ma photo'); ch.onclick = () => openPgu(false); head.append(ch); }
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
    // Supprimer son profil : confirmation en retapant son pseudo
    const danger = el('details', 'danger-zone');
    const sum = el('summary', null, 'Supprimer mon compte');
    const note = el('div', 'muted small', 'Définitif : ton niveau, tes victoires et ta photo sur Partiz sont effacés. Ton profil PGU, lui, n\u2019est pas touché.');
    const inp = el('input'); inp.placeholder = `Tape « ${p.name} » pour confirmer`; inp.autocomplete = 'off';
    const del = el('button', 'btn danger small', 'Supprimer définitivement');
    del.onclick = async () => {
      try { await apiCall('/api/me', { confirm: inp.value }, 'DELETE'); }
      catch (err) { return toast(err.message); }
      token = null; me = null; store.set('partiz-token', null);
      closeProfile(); renderMe(); loadLeaderboard(); socket.disconnect().connect(); toast('Ton compte Partiz a été supprimé.');
    };
    danger.append(sum, note, inp, del);
    card.append(danger);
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
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeProfile(); closeFriends(); } });

// --- Amis PGU : en ligne, rejoindre leur salon, les inviter dans le sien ---
let friendsTimer = null;
async function openFriends() {
  if (!me) return openPgu();
  $('friendsModal').classList.remove('hidden');
  await renderFriends();
  clearInterval(friendsTimer); friendsTimer = setInterval(renderFriends, 8000);
}
function closeFriends() { $('friendsModal').classList.add('hidden'); clearInterval(friendsTimer); }
$('friendsModal').onclick = e => { if (e.target.id === 'friendsModal') closeFriends(); };
async function renderFriends() {
  const card = $('friendsCard');
  let d;
  try { d = await apiCall('/api/pgu-friends'); } catch (err) { card.innerHTML = ''; card.append(el('div', 'muted', err.message)); return; }
  card.innerHTML = '';
  const close = el('button', 'close', '✕'); close.onclick = closeFriends;
  card.append(close, el('h3', null, '👥 Amis PGU'));
  if (room) card.append(el('div', 'muted small', `Invite tes amis connectés dans ton salon ${room.game.name} (${room.code}).`));
  const list = el('div', 'friends-list');
  const sorted = d.friends.sort((a, b) => b.online - a.online);
  for (const f of sorted) {
    const row = el('div', 'friend-row');
    const dot = el('span', 'dot ' + (f.online ? 'on' : 'off'));
    const info = el('div', 'friend-info');
    info.append(el('b', null, f.name), el('span', 'muted small', f.online ? (f.room ? `🎮 ${f.room.game}${f.room.open ? ' · place libre' : ' · en partie'}` : 'en ligne') : 'hors ligne'));
    row.append(avatarEl(f, undefined, 'avatar sm'), dot, info);
    if (room && f.online && (!f.room || f.room.code !== room.code)) { const b = el('button', 'btn small', 'Inviter'); b.onclick = () => socket.emit('pguInvite', f.id); row.append(b); }
    else if (!room && f.room) { const b = el('button', 'btn small', 'Rejoindre'); b.onclick = () => { closeFriends(); socket.emit('join', f.room.code); }; row.append(b); }
    list.append(row);
  }
  if (!sorted.length) list.append(el('div', 'muted', 'Aucun de tes amis PGU n’a encore joué à Partiz.'));
  card.append(list);
  if (d.missing) card.append(el('div', 'muted small', `${d.missing} ami${d.missing > 1 ? 's' : ''} PGU ${d.missing > 1 ? 'n’ont' : 'n’a'} pas encore de profil Partiz.`));
  const add = el('button', 'link', 'Ajouter des amis sur PGU ↗'); add.onclick = () => openPgu(false);
  card.append(add);
}
$('inviteFriendsBtn').onclick = () => openFriends();
socket.on('accountDeleted', () => { token = null; me = null; store.set('partiz-token', null); renderMe(); });
socket.on('pguInvite', inv => {
  const c = $('inviteCard'); c.innerHTML = '';
  const txt = el('div', 'invite-txt'); txt.append(el('b', null, `${inv.from} t’invite !`), el('span', 'muted small', `${inv.game} · salon ${inv.code}`));
  const yes = el('button', 'btn small', 'Rejoindre'); yes.onclick = () => { c.classList.add('hidden'); closeFriends(); socket.emit('join', inv.code); };
  const no = el('button', 'btn ghost small', 'Plus tard'); no.onclick = () => c.classList.add('hidden');
  c.append(avatarEl({ name: inv.from, avatar: inv.avatar }, undefined, 'avatar sm'), txt, yes, no);
  c.classList.remove('hidden');
  clearTimeout(c._t); c._t = setTimeout(() => c.classList.add('hidden'), 30000);
});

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
  await pguLoginFromHash();
  if (token) {
    try { me = (await apiCall('/api/me')).user; }
    catch { token = null; store.set('partiz-token', null); }
  }
  renderMe(); loadLeaderboard();
})();

// ================== TABLE DES JEUX DE CARTES ==================
let prevCouleursHand = null, lastPlayedRect = null;
// Choix de la couleur après un joker : fenêtre au centre de l'écran
function openColorPicker(card) {
  document.querySelector('.picker-modal')?.remove();
  const m = el('div', 'picker-modal');
  const box = el('div', 'picker-box');
  const preview = uCard(card); preview.classList.add('picker-card');
  box.append(preview, el('div', 'picker-title', 'Quelle couleur ?'));
  const grid = el('div', 'picker-grid');
  for (const [k, nm] of [['r', 'Rouge'], ['j', 'Jaune'], ['v', 'Vert'], ['b', 'Bleu']]) {
    const b = el('button', 'pick c-' + k, nm);
    b.onclick = () => { FX.play('click'); m.remove(); socket.emit('move', { type: 'play', id: card.id, color: k }); };
    grid.append(b);
  }
  const cancel = el('button', 'link', 'Annuler'); cancel.onclick = () => m.remove();
  box.append(grid, cancel);
  m.append(box);
  m.onclick = e => { if (e.target === m) m.remove(); };
  document.body.append(m);
}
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
        const from = e.p === myIdx() && lastPlayedRect ? lastPlayedRect : handOrSeat(e.p);
        if (e.p === myIdx()) lastPlayedRect = null;
        const a = FX.fly(from, top || document.querySelector('.discard'), () => uCard(e.card), { rotate: ((e.card.id * 47) % 30) - 15, dur: 420 });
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
      else if ((s.winners || [s.winner]).includes(me)) { FX.banner(s.winners?.length > 1 ? '🏆 Victoire d\u2019équipe !' : '🏆 Victoire !', 'win', 2000); FX.play('win'); FX.confetti(); FX.vibrate([80, 60, 160]); }
      else if (me !== -1) { FX.banner('😢 Perdu…', 'bad', 1600); FX.play('lose'); }
      else FX.banner(`🏆 ${r.players[s.winner]?.name} gagne !`, 'good', 1600);
    }, r.game.id.startsWith('billard') && s.shot ? (s.shot.frames.length / 100) * 1000 : 700);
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

// ================== LOUP-GAROU ==================
const LG_ROLES = {
  loup: ['🐺', 'Loup-Garou', 'Chaque nuit, la meute choisit une victime. Le jour, fais-toi passer pour un villageois !'],
  villageois: ['🧑‍🌾', 'Villageois', 'Aucun pouvoir, mais ta voix compte : débats, démasque les loups et vote.'],
  voyante: ['🔮', 'Voyante', 'Chaque nuit, découvre le vrai rôle d’un joueur.'],
  sorciere: ['🧪', 'Sorcière', 'Potion de vie pour sauver la victime des loups, potion de mort pour éliminer quelqu’un. Une fois chacune.'],
  chasseur: ['🏹', 'Chasseur', 'Si tu meurs, tu tires une dernière balle.'],
  cupidon: ['💘', 'Cupidon', 'La 1re nuit, désigne deux amoureux : si l’un meurt, l’autre aussi.'],
  petitefille: ['👧', 'Petite Fille', 'Pendant le tour des loups, entrouvre ton rideau pour les espionner… mais attention à ne pas te faire repérer !'],
  garde: ['🛡️', 'Garde', 'Chaque nuit, protège un joueur de toutes les morts. Jamais le même deux nuits de suite.'],
  assassin: ['🗡️', 'Assassin', 'Tu gagnes seul. Chaque nuit, tu tues quelqu\u2019un. Les loups ne peuvent pas te dévorer.'],
  pyromane: ['🔥', 'Pyromane', 'Tu gagnes seul. Arrose d\u2019huile 1 ou 2 joueurs par nuit, puis allume ton briquet (une seule fois) !'],
};
const LG_SPECIAL = ['voyante', 'sorciere', 'garde', 'chasseur', 'cupidon', 'petitefille', 'assassin', 'pyromane'];
const LG_STEPS = { cupidon: '💘 Cupidon choisit deux amoureux…', voyante: '🔮 La Voyante consulte sa boule de cristal…', garde: '🛡️ Le Garde choisit qui protéger…', loups: '🐺 Les loups-garous choisissent leur victime…', assassin: '🗡️ L\u2019Assassin aiguise sa lame…', pyromane: '🔥 Le Pyromane rôde avec son bidon d\u2019huile…', sorciere: '🧪 La Sorcière prépare ses potions…' };
const lg = { sel: [], witch: { save: false, kill: null, picking: false }, skew: 0, seq: null };
const lgName = i => room.players[i]?.name || '?';
const lgFmt = t => t.replace(/\{(\d+)\}/g, (_, i) => lgName(+i));

STATUS.loupgarou = s => {
  if (s.phase === 'end') return s.log[s.log.length - 1]?.txt || 'Partie terminée';
  if (s.phase === 'night') return s.toAct ? '🎯 À toi d’agir !' : LG_STEPS[s.step] || '🌙 La nuit…';
  if (s.phase === 'day') return '☀️ Le village débat…';
  if (s.phase === 'vote') return s.toAct ? '⚖️ À toi de voter !' : '⚖️ Le village vote…';
  if (s.phase === 'hunter') return s.toAct ? '🏹 Tire ta dernière balle !' : `🏹 ${lgName(s.hunter)} vise…`;
  return '';
};

RENDER.loupgarou = (board, s) => {
  const me = myIdx(), n = room.players.length;
  if (lg.seq !== s.seq) { lg.sel = []; lg.witch = { save: false, kill: null, picking: false }; lg.seq = s.seq; }
  lg.skew = (s.serverNow || Date.now()) - Date.now();
  const night = s.phase === 'night', myRole = s.myRole, dead = me !== -1 && !s.alive[me];
  const wrap = el('div', 'lg ' + (night ? 'night' : s.phase === 'end' ? 'end' : 'day'));

  // Ciel : phase et compte à rebours
  const sky = el('div', 'lg-sky');
  const title = { night: `🌙 Nuit ${s.night}`, day: `☀️ Jour ${s.night}`, vote: '⚖️ Vote du village', hunter: '🏹 Le Chasseur', end: '🏁 Fin de la partie' }[s.phase];
  sky.append(el('div', 'lg-title', title));
  if (night) sky.append(el('div', 'lg-step', LG_STEPS[s.step] || ''));
  if (night && s.peeking) sky.append(el('div', 'peek-tag', '👀 Ton rideau est entrouvert'));
  if (s.deadline) { const c = el('div', 'lg-timer'); c.dataset.deadline = s.deadline; sky.append(c); }
  if (s.composition) {
    const comp = el('div', 'lg-comp');
    for (const [r, k] of Object.entries(s.composition)) { const c = el('span', 'comp-chip', `${LG_ROLES[r][0]}${k > 1 ? ' ×' + k : ''}`); c.title = LG_ROLES[r][1]; comp.append(c); }
    sky.append(comp);
  }
  wrap.append(sky);

  // Que puis-je faire en cliquant sur une maison ?
  let pick = null; // fonction(i) si un clic sur une maison fait une action
  let canPick = () => false;
  const others = i => i !== me && s.alive[i];
  if (s.toAct && night && s.step === 'cupidon') { canPick = i => s.alive[i]; pick = i => { lg.sel = lg.sel.includes(i) ? lg.sel.filter(x => x !== i) : [...lg.sel, i].slice(-2); if (lg.sel.length === 2) socket.emit('move', { type: 'act', targets: lg.sel }); else renderRoom(); }; }
  else if (s.toAct && night && s.step === 'voyante') { canPick = others; pick = i => socket.emit('move', { type: 'act', target: i }); }
  else if (s.toAct && night && s.step === 'garde') { canPick = i => s.alive[i] && i !== s.lastGuard; pick = i => socket.emit('move', { type: 'act', target: i }); }
  else if (s.toAct && night && s.step === 'assassin') { canPick = others; pick = i => socket.emit('move', { type: 'act', target: i }); }
  else if (s.toAct && night && s.step === 'pyromane') { canPick = others; pick = i => { lg.sel = lg.sel.includes(i) ? lg.sel.filter(x => x !== i) : [...lg.sel, i].slice(-2); renderRoom(); }; }
  else if (myRole === 'loup' && !dead && night && s.step === 'loups') { canPick = i => others(i) && s.roles[i] !== 'loup'; pick = i => socket.emit('move', { type: 'act', target: i }); }
  else if (s.toAct && night && s.step === 'sorciere' && lg.witch.picking) { canPick = others; pick = i => { lg.witch.kill = i; lg.witch.picking = false; renderRoom(); }; }
  else if (s.phase === 'vote' && !dead && me !== -1) { canPick = others; pick = i => socket.emit('move', { type: 'vote', target: i }); }
  else if (s.phase === 'hunter' && s.toAct) { canPick = others; pick = i => socket.emit('move', { type: 'shoot', target: i }); }

  // Le village : les maisons en cercle autour du feu
  const village = el('div', 'village');
  const center = el('div', 'campfire');
  center.append(el('div', 'fire', night ? '🌕' : s.phase === 'end' ? '🏁' : '🔥'));
  village.append(center);
  const base = me === -1 ? 0 : me;
  const tally = {};
  for (const t of Object.values(s.votes || {})) tally[t] = (tally[t] || 0) + 1;
  const claws = {};
  for (const t of Object.values(s.wolfVotes || {})) claws[t] = (claws[t] || 0) + 1;
  for (let k = 0; k < n; k++) {
    const i = (base + k) % n, pl = room.players[i];
    const ang = Math.PI / 2 + (k * 2 * Math.PI) / n;
    const h = el('button', 'house' + (s.alive[i] ? '' : ' dead') + (i === me ? ' me' : ''));
    h.dataset.p = i;
    h.style.left = `${50 + 41 * Math.cos(ang)}%`; h.style.top = `${50 + 39 * Math.sin(ang)}%`;
    const roof = el('div', 'roof', s.alive[i] ? (night ? '🏚️' : '🏠') : '🪦');
    const av = avatarEl(pl, pl?.color); av.classList.add('house-av'); if (pl?.bot) av.textContent = '🤖';
    h.append(roof, av, el('div', 'house-name', pl?.name || '?'));
    const role = s.roles[i];
    if (role) { const R = LG_ROLES[role]; h.append(el('div', 'house-role', `${R[0]} ${R[1]}`)); }
    if (s.lover === i || (s.lovers && s.lovers.includes(i))) h.append(el('div', 'house-tag', '💘'));
    if (s.doused?.includes(i)) h.append(el('div', 'house-tag oil', '🛢️'));
    if (s.lastGuard === i && s.alive[i]) h.append(el('div', 'house-tag shield', '🛡️'));
    if (tally[i]) h.append(el('div', 'house-votes', `🗳️ ${tally[i]}`));
    if (claws[i]) h.append(el('div', 'house-claws', '🐾'.repeat(claws[i])));
    if (s.votes && s.votes[me] === i) h.classList.add('my-vote');
    if (s.wolfVotes && s.wolfVotes[me] === i) h.classList.add('my-vote');
    if (lg.sel.includes(i) || lg.witch.kill === i) h.classList.add('selected');
    if (s.victim === i) h.classList.add('victim');
    if (pick && canPick(i)) { h.classList.add('target'); h.onclick = () => { FX.play('click'); pick(i); }; }
    else h.disabled = true;
    village.append(h);
  }
  wrap.append(village);

  // Panneau : mon rôle et mes actions
  const panel = el('div', 'lg-panel');
  if (myRole) {
    const R = LG_ROLES[myRole];
    const card = el('div', 'role-card role-' + myRole);
    card.append(el('div', 'role-icon', R[0]));
    const txt = el('div');
    txt.append(el('div', 'role-name', `Tu es ${R[1]}` + (dead ? ' (mort 👻)' : '')), el('div', 'role-desc', R[2]));
    if (s.lover != null) txt.append(el('div', 'role-desc lover', `💘 Tu es amoureux(se) de ${lgName(s.lover)}.`));
    card.append(txt);
    panel.append(card);
  }
  const act = el('div', 'lg-action');
  const btn = (txt, cls, fn) => { const b = el('button', 'btn ' + cls, txt); b.onclick = () => { FX.play('click'); fn(); }; act.append(b); return b; };
  let help = '';
  if (me === -1) help = '👀 Tu regardes la partie : tu vois tous les rôles.';
  else if (dead && s.phase !== 'end' && !(s.phase === 'hunter' && s.toAct)) help = '👻 Tu es mort : tu vois tous les rôles et tu parles avec les autres fantômes.';
  else if (night && s.toAct && s.step === 'cupidon') help = `💘 Touche deux maisons pour unir deux amoureux (${lg.sel.length}/2).`;
  else if (night && s.toAct && s.step === 'voyante') { help = '🔮 Touche la maison dont tu veux découvrir le rôle.'; btn('Ne rien regarder', 'ghost', () => socket.emit('move', { type: 'pass' })); }
  else if (night && s.toAct && s.step === 'garde') help = '🛡️ Touche la maison à protéger cette nuit' + (s.lastGuard != null && s.alive[s.lastGuard] ? ` (pas ${lgName(s.lastGuard)}, protégé(e) la nuit dernière).` : '.');
  else if (night && s.toAct && s.step === 'assassin') { help = '🗡️ Touche la maison de ta cible.'; btn('Épargner tout le monde', 'ghost', () => socket.emit('move', { type: 'pass' })); }
  else if (night && s.toAct && s.step === 'pyromane') {
    const n = s.doused?.length || 0;
    help = `🛢️ Choisis 1 ou 2 maisons à arroser d'huile (${lg.sel.length}/2)` + (n ? ` · ${n} arrosé${n > 1 ? 's' : ''} pour l'instant.` : '.');
    const b = btn(`🛢️ Arroser${lg.sel.length ? ' (' + lg.sel.map(lgName).join(' et ') + ')' : ''}`, '', () => socket.emit('move', { type: 'act', targets: lg.sel }));
    b.disabled = !lg.sel.length;
    if (s.lighter && n) btn(`🔥 Allumer le briquet (${n} maison${n > 1 ? 's' : ''})`, 'fire', () => socket.emit('move', { type: 'ignite' }));
    btn('Ne rien faire', 'ghost', () => socket.emit('move', { type: 'pass' }));
  }
  else if (night && myRole === 'loup' && s.step === 'loups') help = s.wolfTarget != null ? `🐺 La meute vise ${lgName(s.wolfTarget)}. Toute la meute doit choisir la même maison.` : '🐺 Touche la maison de votre victime (discutez dans le chat de la meute).';
  else if (night && s.toAct && s.step === 'sorciere') {
    help = s.victim != null ? `🧪 Les loups ont attaqué ${lgName(s.victim)}.` : '🧪 Les loups n’ont attaqué personne cette nuit.';
    if (s.potions.life && s.victim != null) { const b = btn(lg.witch.save ? '✅ Je la sauve' : '💚 Potion de vie', lg.witch.save ? '' : 'ghost', () => { lg.witch.save = !lg.witch.save; renderRoom(); }); }
    if (s.potions.death) btn(lg.witch.kill != null ? `☠️ ${lgName(lg.witch.kill)}` : lg.witch.picking ? 'Touche une maison…' : '☠️ Potion de mort', lg.witch.kill != null ? '' : 'ghost', () => { lg.witch.picking = !lg.witch.picking; lg.witch.kill = null; renderRoom(); });
    btn('Valider', '', () => socket.emit('move', { type: 'witch', save: lg.witch.save, kill: lg.witch.kill }));
  }
  else if (night && myRole === 'petitefille' && s.step === 'loups') {
    if (s.peeking) {
      help = `👀 Rideau entrouvert : tu lis la meute dans le chat (sans leurs noms) et tu pourrais reconnaître un loup… Risque d'être repérée : ${s.peekRisk} %`;
      btn('🙈 Refermer le rideau', 'ghost', () => socket.emit('move', { type: 'peek', open: false }));
    } else {
      help = s.spotted ? '😱 La meute sait déjà qui tu es… Tu peux quand même espionner.' : `🪟 Les loups rôdent… Entrouvrir le rideau ? Risque d'être repérée : ${s.peekRisk} %`;
      btn('👀 Entrouvrir le rideau', 'peek', () => socket.emit('move', { type: 'peek', open: true }));
    }
  }
  else if (night) help = myRole === 'petitefille' ? '👧 Ton rideau est fermé. Tu pourras espionner pendant le tour des loups.' : '😴 Tu dors… Attends que le jour se lève.';
  else if (s.phase === 'day') { help = '💬 Débattez dans le chat. Qui est louche ?'; const b = btn(s.skipped ? `⏩ En attente (${s.skip}/${s.alive.filter(Boolean).length})` : `⏩ Passer au vote (${s.skip}/${s.alive.filter(Boolean).length})`, 'ghost', () => socket.emit('move', { type: 'skip' })); b.disabled = s.skipped; }
  else if (s.phase === 'vote') help = s.votes[me] != null ? `🗳️ Tu as voté contre ${lgName(s.votes[me])}. Tu peux changer d'avis.` : '⚖️ Touche la maison du joueur à éliminer.';
  else if (s.phase === 'hunter') help = s.toAct ? '🏹 Touche la maison de celui que tu emportes avec toi !' : `🏹 ${lgName(s.hunter)} choisit sa cible…`;
  else if (s.phase === 'end') help = s.log[s.log.length - 1]?.txt || '';
  act.prepend(el('div', 'lg-help' + (s.toAct || (myRole === 'loup' && night && s.step === 'loups') ? ' mine' : ''), help));
  panel.append(act);
  // Infos privées (rôle découvert, amoureux…)
  if (s.priv?.length > 1) {
    const pv = el('div', 'lg-priv');
    s.priv.slice(1).slice(-4).forEach(m => pv.append(el('div', null, lgFmt(m.txt))));
    panel.append(pv);
  }
  wrap.append(panel);

  // Journal de la partie
  const logBox = el('div', 'lg-log');
  s.log.slice(-8).forEach(l => logBox.append(el('div', 'log-' + l.kind, lgFmt(l.txt))));
  wrap.append(logBox);
  board.append(wrap);
  lgTick();
};

// Compte à rebours
function lgTick() {
  document.querySelectorAll('.lg-timer').forEach(t => {
    const ms = Math.max(0, +t.dataset.deadline - (Date.now() + lg.skew));
    const sec = Math.ceil(ms / 1000);
    t.textContent = `⏳ ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    t.classList.toggle('hurry', sec <= 5);
  });
}
setInterval(lgTick, 250);

ANIM.loupgarou = (prev, s) => {
  if (prev.phase !== s.phase) {
    if (s.phase === 'night') { FX.banner(`🌙 La nuit ${s.night} tombe…`, 'night', 1400); FX.play('howl'); }
    else if (s.phase === 'day') FX.banner('☀️ Le jour se lève', 'good', 1300);
    else if (s.phase === 'vote') FX.banner('⚖️ Place au vote !', 'turn', 1200);
    else if (s.phase === 'hunter') FX.banner('🏹 Le Chasseur tire !', 'bad', 1200);
  }
  const newDeaths = s.alive.map((a, i) => (!a && prev.alive[i] ? i : -1)).filter(i => i >= 0);
  newDeaths.forEach((i, k) => setTimeout(() => { const h = document.querySelector(`.house[data-p="${i}"]`); FX.bubble(h, '💀', 'bad'); FX.shake(h); FX.play('lose'); }, 400 + k * 500));
  if (s.toAct && !prev.toAct) { FX.play('turn'); FX.vibrate(80); if (s.phase === 'night') FX.banner('🎯 À toi d’agir !', 'turn', 1000); }
};

// Réglages du Loup-Garou (salon d'attente) : l'hôte les modifie, les autres les voient
SETTINGS.loupgarou = board => {
  const st = room.settings, host = room.host === socket.id, n = room.players.length;
  const send = () => socket.emit('settings', st);
  const box = el('div', 'lg-settings');
  box.append(el('h3', null, host ? '⚙️ Réglages de la partie' : '⚙️ Réglages (choisis par l’hôte)'));
  // Aperçu de la composition
  const comp = el('div', 'set-comp');
  comp.append(el('div', 'set-label', `Composition pour ${Math.max(5, n)} joueurs${n < 5 ? ' (5 minimum)' : ''}`));
  const chips = el('div', 'lg-comp');
  for (const [r, k] of Object.entries(room.preview || {})) { const c = el('span', 'comp-chip big', `${LG_ROLES[r][0]} ${LG_ROLES[r][1]}${k > 1 ? ' ×' + k : ''}`); chips.append(c); }
  comp.append(chips);
  box.append(comp);
  // Nombre de loups
  const wl = el('div', 'set-row');
  wl.append(el('div', 'set-label', '🐺 Nombre de loups'));
  const seg = el('div', 'seg');
  [[0, `Auto (${Math.max(1, Math.floor(Math.max(5, n) / 4))})`], [1, '1'], [2, '2'], [3, '3'], [4, '4']].forEach(([v, t]) => {
    const b = el('button', 'seg-btn' + (st.wolves === v ? ' on' : ''), t); b.disabled = !host;
    b.onclick = () => { st.wolves = v; send(); };
    seg.append(b);
  });
  wl.append(seg); box.append(wl);
  // Rôles
  const rl = el('div', 'set-row');
  rl.append(el('div', 'set-label', '🎭 Rôles en jeu (les autres sont villageois)'));
  const roles = el('div', 'role-toggles');
  for (const r of LG_SPECIAL) {
    const [ic, nm, desc] = LG_ROLES[r];
    const b = el('button', 'role-toggle' + (st.roles[r] ? ' on' : '') + (['assassin', 'pyromane'].includes(r) ? ' solo' : ''));
    b.append(el('span', 'rt-icon', ic), el('span', 'rt-name', nm));
    if (['assassin', 'pyromane'].includes(r)) b.append(el('span', 'rt-solo', 'solo'));
    b.title = desc; b.disabled = !host;
    b.onclick = () => { st.roles[r] = !st.roles[r]; send(); };
    roles.append(b);
  }
  rl.append(roles); box.append(rl);
  // Durées
  const dl = el('div', 'set-row');
  dl.append(el('div', 'set-label', '⏱️ Durées'));
  for (const [k, label, min, max, stepv] of [['step', '🌙 Nuit (par rôle)', 10, 60, 5], ['day', '☀️ Débat', 20, 240, 10], ['vote', '⚖️ Vote', 15, 120, 5]]) {
    const row = el('label', 'dur');
    const val = el('b', null, fmtDur(st.durations[k]));
    const r = el('input'); r.type = 'range'; r.min = min; r.max = max; r.step = stepv; r.value = st.durations[k]; r.disabled = !host;
    r.oninput = () => { val.textContent = fmtDur(+r.value); };
    r.onchange = () => { st.durations[k] = +r.value; send(); };
    row.append(el('span', null, label), r, val);
    dl.append(row);
  }
  box.append(dl);
  board.append(box);
};
function fmtDur(sec) { return sec >= 60 ? `${Math.floor(sec / 60)} min${sec % 60 ? ' ' + (sec % 60) + ' s' : ''}` : `${sec} s`; }
