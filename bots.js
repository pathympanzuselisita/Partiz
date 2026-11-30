// Intelligence des bots. Chaque fonction reçoit la vue du jeu telle qu'un joueur la voit
// (les bots ne voient pas les cartes cachées) et renvoie le coup à jouer, ou null.
const GAMES = require('./games');

const NAMES = ['Robo Léo', 'Bip Bop', 'Zézette', 'Pixel', 'Capitaine Bot', 'Nono', 'Tchip', 'Mme Circuit', 'Gizmo', 'Turbo'];
const rand = a => a[Math.floor(Math.random() * a.length)];
const clone = o => JSON.parse(JSON.stringify(o));

// ---------- Morpion : minimax parfait (avec un peu d'erreur pour rester battable) ----------
const LINES = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
function tttWinner(b) { for (const [a, c, d] of LINES) if (b[a] !== null && b[a] === b[c] && b[a] === b[d]) return b[a]; return null; }
function minimax(b, p, me) {
  const w = tttWinner(b);
  if (w !== null) return w === me ? 10 : -10;
  if (b.every(x => x !== null)) return 0;
  let best = p === me ? -99 : 99;
  for (let i = 0; i < 9; i++) if (b[i] === null) {
    b[i] = p; const v = minimax(b, 1 - p, me); b[i] = null;
    best = p === me ? Math.max(best, v) : Math.min(best, v);
  }
  return best;
}
function morpion(s, me) {
  const free = s.board.map((v, i) => (v === null ? i : -1)).filter(i => i >= 0);
  if (Math.random() < 0.15) return { cell: rand(free) };
  let best = -99, moves = [];
  for (const i of free) {
    const b = [...s.board]; b[i] = me;
    const v = minimax(b, 1 - me, me);
    if (v > best) { best = v; moves = [i]; } else if (v === best) moves.push(i);
  }
  return { cell: rand(moves) };
}

// ---------- Puissance 4 : recherche à 5 coups ----------
function p4(s, me) {
  const W = 7, H = 6;
  const drop = (b, c) => { for (let r = H - 1; r >= 0; r--) if (b[r][c] === null) return r; return -1; };
  const score = (b, p) => {
    let sc = 0;
    for (let r = 0; r < H; r++) if (b[r][3] === p) sc += 3;
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) for (const [dr, dc] of [[0,1],[1,0],[1,1],[1,-1]]) {
      const cells = [0,1,2,3].map(k => [r + dr * k, c + dc * k]);
      if (!cells.every(([rr, cc]) => rr >= 0 && rr < H && cc >= 0 && cc < W)) continue;
      const v = cells.map(([rr, cc]) => b[rr][cc]);
      const mine = v.filter(x => x === p).length, theirs = v.filter(x => x === 1 - p).length;
      if (mine === 4) sc += 1000; else if (mine === 3 && !theirs) sc += 6; else if (mine === 2 && !theirs) sc += 2;
      if (theirs === 3 && !mine) sc -= 8;
    }
    return sc;
  };
  const wins = (b, p) => score(b, p) >= 1000;
  const order = [3, 2, 4, 1, 5, 0, 6];
  function nega(b, depth, p, a, beta) {
    if (wins(b, 1 - p)) return -100000 - depth;
    if (depth === 0) return score(b, p) - score(b, 1 - p);
    let best = -Infinity, any = false;
    for (const c of order) {
      const r = drop(b, c); if (r < 0) continue; any = true;
      b[r][c] = p; const v = -nega(b, depth - 1, 1 - p, -beta, -a); b[r][c] = null;
      if (v > best) best = v;
      if (best > a) a = best;
      if (a >= beta) break;
    }
    return any ? best : 0;
  }
  const b = clone(s.board);
  if (Math.random() < 0.12) { // petite erreur de temps en temps pour rester battable
    const free = order.filter(c => drop(b, c) >= 0);
    return { col: rand(free) };
  }
  let best = -Infinity, cols = [];
  for (const c of order) {
    const r = drop(b, c); if (r < 0) continue;
    b[r][c] = me; const v = -nega(b, 4, 1 - me, -Infinity, Infinity) + Math.random() * 2; b[r][c] = null;
    if (v > best) { best = v; cols = [c]; }
  }
  return { col: cols[0] };
}

// ---------- Pipopipette : ferme les carrés, évite d'offrir un 3e côté ----------
function pipopipette(s) {
  const n = s.n;
  const sides = (h, v, i, j) => (h[i][j] !== null) + (h[i + 1][j] !== null) + (v[i][j] !== null) + (v[i][j + 1] !== null);
  const lines = [];
  for (let r = 0; r <= n; r++) for (let c = 0; c < n; c++) if (s.h[r][c] === null) lines.push({ kind: 'h', r, c });
  for (let r = 0; r < n; r++) for (let c = 0; c <= n; c++) if (s.v[r][c] === null) lines.push({ kind: 'v', r, c });
  const evalLine = L => {
    const h = s.h.map(x => [...x]), v = s.v.map(x => [...x]);
    (L.kind === 'h' ? h : v)[L.r][L.c] = 9;
    let closes = 0, gives = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      if (s.boxes[i][j] !== null) continue;
      const k = sides(h, v, i, j);
      if (k === 4) closes++; else if (k === 3) gives++;
    }
    return { closes, gives };
  };
  const scored = lines.map(L => ({ L, ...evalLine(L), rnd: Math.random() }));
  scored.sort((a, b) => b.closes - a.closes || a.gives - b.gives || a.rnd - b.rnd);
  const { kind, r, c } = scored[0].L;
  return { kind, r, c };
}

// ---------- Dames : regarde un coup à l'avance (pièces gagnées / perdues) ----------
function dames(s, me) {
  const D = GAMES.dames;
  const count = (b, p) => b.flat().reduce((t, x) => t + (x && x.p === p ? (x.k ? 3 : 1) : 0), 0);
  let best = -Infinity, pick = 0;
  s.moves.forEach((m, i) => {
    const t = clone(s);
    D.move(t, me, { i });
    let v = count(t.board, me) - count(t.board, 1 - me);
    if (t.winner === me) v += 1000;
    else if (t.moves.length) {
      // pire réponse adverse
      let worst = Infinity;
      for (let k = 0; k < Math.min(t.moves.length, 30); k++) {
        const u = clone(t); D.move(u, 1 - me, { i: k });
        worst = Math.min(worst, count(u.board, me) - count(u.board, 1 - me));
      }
      v = worst;
    }
    const to = m.path[m.path.length - 1], row = Math.floor(to / 10);
    v += (me === 0 ? 9 - row : row) * 0.05 + Math.random() * 0.3; // avancer un peu
    if (v > best) { best = v; pick = i; }
  });
  return { i: pick };
}

// ---------- Billard : teste des tirs avec la vraie physique ----------
function billard(s, me) {
  const B = GAMES.billard, R = B.R, G = GAMES[s.teams ? 'billard2' : 'billard'];
  const POCK = [[0, 0], [B.W / 2, -6], [B.W, 0], [0, B.H], [B.W / 2, B.H + 6], [B.W, B.H]];
  const group = s.groups[me % 2];
  const mine = b => (group === 'pleines' ? b.n >= 1 && b.n <= 7 : group === 'rayées' ? b.n >= 9 : b.n !== 8 && b.n !== 0);
  const left = s.balls.filter(b => !b.in && b.n !== 0 && mine(b));
  const targets = group && !left.length ? s.balls.filter(b => b.n === 8 && !b.in) : left.length ? left : s.balls.filter(b => !b.in && b.n !== 0 && b.n !== 8);
  const base = clone({ ...s, shot: null });

  const candidates = cue => {
    const list = [];
    for (const t of targets) for (const [px, py] of POCK) {
      const dx = px - t.x, dy = py - t.y, d = Math.hypot(dx, dy);
      const gx = t.x - (dx / d) * 2 * R, gy = t.y - (dy / d) * 2 * R;
      const ax = gx - cue.x, ay = gy - cue.y, ad = Math.hypot(ax, ay);
      const cut = Math.acos(Math.max(-1, Math.min(1, (ax * dx + ay * dy) / (ad * d))));
      if (cut > 1.3) continue;
      list.push({ angle: Math.atan2(ay, ax), cost: cut * 2 + (ad + d) / 600 });
    }
    return list.sort((a, b) => a.cost - b.cost).slice(0, 8);
  };
  const trial = (st, shot) => {
    const t = clone(st);
    t.balls[0].in = false;
    const err = G.move(t, me, { type: 'shoot', ...shot });
    if (typeof err === 'string') return -1e9;
    if (t.winners) return t.winners.includes(me) ? 1e6 : -1e6;
    if (t.turn === me) return 1000;                // a empoché, rejoue
    return t.ballInHand ? -500 : 0;                // faute ou simple passage
  };
  const best = st => {
    const cue = st.balls[0];
    let top = { score: -Infinity, shot: { angle: Math.random() * 6.28, power: 0.5 } };
    const cands = candidates(cue);
    if (!st.broke) cands.unshift({ angle: Math.atan2(250 - cue.y, 700 - cue.x) + (Math.random() - 0.5) * 0.02, cost: 0 });
    for (const c of cands) for (const power of st.broke ? [0.3, 0.5, 0.75] : [1]) {
      const shot = { angle: c.angle + (Math.random() - 0.5) * 0.012, power };
      const sc = trial(st, shot) - c.cost * 10;
      if (sc > top.score) top = { score: sc, shot };
      if (top.score >= 1e6) return top;
    }
    return top;
  };

  if (s.ballInHand && s.broke) {
    // Bille en main : essaie quelques emplacements
    let pick = null;
    const spots = [];
    for (const t of targets.slice(0, 4)) for (const [px, py] of POCK) {
      const dx = t.x - px, dy = t.y - py, d = Math.hypot(dx, dy);
      spots.push({ x: t.x + (dx / d) * 120, y: t.y + (dy / d) * 120 });
    }
    for (const sp of spots.sort(() => Math.random() - 0.5).slice(0, 5)) {
      if (sp.x < R || sp.x > B.W - R || sp.y < R || sp.y > B.H - R) continue;
      if (base.balls.some(b => !b.in && b.n !== 0 && Math.hypot(b.x - sp.x, b.y - sp.y) < 2 * R + 1)) continue;
      const st = clone(base); Object.assign(st.balls[0], { x: sp.x, y: sp.y, in: false });
      const r = best(st);
      if (!pick || r.score > pick.score) pick = { ...r, spot: sp };
      if (pick.score >= 1000) break;
    }
    if (pick) return [{ type: 'place', x: pick.spot.x, y: pick.spot.y }, { type: 'shoot', ...pick.shot }];
  }
  if (s.balls[0].in) return [{ type: 'place', x: 250, y: B.H / 2 + (Math.random() - 0.5) * 100 }, { type: 'shoot', angle: 0, power: 0.6 }];
  return { type: 'shoot', ...best(base).shot };
}

// ---------- Couleurs Folles ----------
function couleurs(v) {
  if (v.playable.length) {
    const cards = v.hand.filter(c => v.playable.includes(c.id));
    const rank = c => (c.c === 'w' ? (c.v === '+4' ? 1 : 0) : ['+2', 'passe', 'sens'].includes(c.v) ? 3 : 2) + Math.random() * 0.5;
    const card = cards.sort((a, b) => rank(b) - rank(a))[0];
    const counts = { r: 0, j: 0, v: 0, b: 0 };
    v.hand.forEach(c => { if (counts[c.c] !== undefined && c.id !== card.id) counts[c.c]++; });
    const color = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
    return { type: 'play', id: card.id, color };
  }
  return v.drawn !== null ? { type: 'pass' } : { type: 'draw' };
}

// ---------- Le Menteur ----------
function menteurTurn(v) {
  const pd = v.pending;
  if (pd && pd.lastCards) {
    const have = v.hand.filter(c => c.r === pd.rank).length;
    return pd.count + have > 4 || Math.random() < 0.6 ? { type: 'challenge' } : { type: 'accept' };
  }
  const good = v.hand.filter(c => c.r === v.rank).slice(0, 4);
  if (good.length) {
    // parfois glisse une carte de plus en bluffant
    const extra = Math.random() < 0.25 ? v.hand.filter(c => c.r !== v.rank).slice(0, 1) : [];
    return { type: 'play', ids: [...good, ...extra].slice(0, 4).map(c => c.id) };
  }
  // bluff : 1 ou 2 cartes dont on aura le moins besoin
  const k = Math.random() < 0.7 ? 1 : 2;
  const far = [...v.hand].sort((a, b) => ((b.r - v.rank + 13) % 13) - ((a.r - v.rank + 13) % 13));
  return { type: 'play', ids: far.slice(0, Math.min(k, v.hand.length)).map(c => c.id) };
}
// Décide si un bot crie « Menteur ! » sur la dernière pose
function menteurChallenge(v, me) {
  const pd = v.pending;
  if (!pd || pd.p === me) return false;
  const have = v.hand.filter(c => c.r === pd.rank).length;
  if (pd.count + have > 4) return true; // mensonge certain
  let p = 0.06 + (pd.count >= 3 ? 0.18 : pd.count === 2 ? 0.05 : 0);
  if (pd.lastCards) p += 0.5;
  return Math.random() < p;
}

// ---------- Loup-Garou ----------
// La Petite Fille ouvre son rideau (pas d'action obligatoire : appelée à part par le serveur)
function loupgarouPeek(v) {
  if (v.myRole !== 'petitefille' || v.phase !== 'night' || v.step !== 'loups' || v.peeking || v.spotted) return null;
  return Math.random() < Math.max(0.15, 0.7 - v.peekRisk / 100) ? { type: 'peek', open: true } : null;
}
function loupgarou(v, me) {
  const alive = v.alive.map((x, i) => (x ? i : -1)).filter(i => i >= 0);
  const others = alive.filter(i => i !== me);
  const knownWolves = v.roles.map((r, i) => (r === 'loup' ? i : -1)).filter(i => i >= 0 && v.alive[i] && i !== me);
  const notWolf = others.filter(i => v.roles[i] !== 'loup' || v.myRole !== 'loup');
  if (v.phase === 'night') {
    if (v.step === 'cupidon') { const pick = [...alive].sort(() => Math.random() - 0.5).slice(0, 2); return { type: 'act', targets: pick }; }
    if (v.step === 'voyante') { const unknown = others.filter(i => v.roles[i] === null); return unknown.length ? { type: 'act', target: rand(unknown) } : { type: 'pass' }; }
    if (v.step === 'loups') {
      const prey = others.filter(i => v.roles[i] !== 'loup');
      const girl = prey.find(i => v.roles[i] === 'petitefille');
      if (girl !== undefined && Math.random() < 0.8) return { type: 'act', target: girl }; // repérée !
      // suit le choix déjà fait par la meute, sinon choisit
      const t = v.wolfTarget != null && prey.includes(v.wolfTarget) && Math.random() < 0.85 ? v.wolfTarget : rand(prey);
      return { type: 'act', target: t };
    }
    if (v.step === 'garde') {
      const pool = alive.filter(i => i !== v.lastGuard);
      const t = pool.includes(me) && Math.random() < 0.3 ? me : rand(pool.length ? pool : alive);
      return { type: 'act', target: t };
    }
    if (v.step === 'assassin') return others.length ? { type: 'act', target: rand(others) } : { type: 'pass' };
    if (v.step === 'pyromane') {
      const doused = (v.doused || []).filter(i => v.alive[i]);
      const fresh = others.filter(i => !doused.includes(i));
      // allume quand assez de monde est arrosé (ou s'il ne reste presque personne)
      if (v.lighter && doused.length && (doused.length >= Math.max(2, Math.ceil(others.length / 2)) || !fresh.length || (v.night >= 4 && Math.random() < 0.4))) return { type: 'ignite' };
      if (!fresh.length) return { type: 'pass' };
      return { type: 'act', targets: [...fresh].sort(() => Math.random() - 0.5).slice(0, Math.random() < 0.6 ? 2 : 1) };
    }
    if (v.step === 'sorciere') {
      const mv = { type: 'witch', save: false, kill: null };
      if (v.potions?.life && v.victim != null && (v.victim === me || Math.random() < 0.6)) mv.save = true;
      else if (v.potions?.death && v.night > 1 && Math.random() < 0.25) mv.kill = rand(others);
      return mv;
    }
  }
  if (v.phase === 'day') return Math.random() < 0.5 ? { type: 'skip' } : null;
  if (v.phase === 'vote') {
    const tally = {};
    for (const t of Object.values(v.votes)) tally[t] = (tally[t] || 0) + 1;
    let pool = v.myRole === 'loup' ? others.filter(i => v.roles[i] !== 'loup') : others;
    if (v.myRole !== 'loup' && knownWolves.length) return { type: 'vote', target: rand(knownWolves) }; // la Voyante sait
    const lead = Object.entries(tally).sort((a, b) => b[1] - a[1]).map(([t]) => +t).find(t => pool.includes(t));
    return { type: 'vote', target: lead !== undefined && Math.random() < 0.6 ? lead : rand(pool.length ? pool : others) };
  }
  if (v.phase === 'hunter') {
    const pool = knownWolves.length && v.myRole !== 'loup' ? knownWolves : others;
    return { type: 'shoot', target: rand(pool) };
  }
  return null;
}
const LG_TALK = {
  day: ['Bonjour le village ! 🌞', 'Moi je trouve {x} un peu louche… 🤨', 'Je suis simple villageois, promis 😇', 'Quelqu’un a une info ?', '{x}, tu faisais quoi cette nuit ?', 'Je vote {x} si personne n’a mieux.', 'Restons calmes et réfléchissons 🧠'],
  wolves: ['On prend {x} ? 🐺', 'Pas {x}, trop suspect demain…', 'Ok pour moi 👍', 'Discrets demain hein 🤫'],
};
function loupgarouTalk(v, me, channel) {
  const others = v.alive.map((x, i) => (x && i !== me ? i : -1)).filter(i => i >= 0 && (channel !== 'wolves' || v.roles[i] !== 'loup'));
  if (!others.length) return null;
  return rand(LG_TALK[channel]).replace('{x}', `{${rand(others)}}`);
}

const AI = { loupgarou, morpion, puissance4: p4, pipopipette, dames, billard, billard2: billard, couleurs, menteur: menteurTurn };
module.exports = { AI, NAMES, menteurChallenge, loupgarouTalk, loupgarouPeek };
