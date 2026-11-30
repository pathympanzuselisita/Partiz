// Dames internationales (10x10) — 2 joueurs
// Prise obligatoire, prise majoritaire, dames volantes, rafles.
// Le joueur 0 (blancs) est en bas et monte ; le joueur 1 (noirs) est en haut.
const N = 10;
const DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const inB = (r, c) => r >= 0 && r < N && c >= 0 && c < N;
const sq = (r, c) => r * N + c;

function legalMoves(board, p) {
  const caps = [];
  const simple = [];
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const pc = board[r][c];
    if (!pc || pc.p !== p) continue;
    // Recherche des rafles (la pièce quitte sa case pendant la recherche)
    board[r][c] = null;
    const found = [];
    (function dfs(rr, cc, taken, path) {
      let extended = false;
      for (const [dr, dc] of DIRS) {
        if (!pc.k) {
          const mr = rr + dr, mc = cc + dc, lr = rr + 2 * dr, lc = cc + 2 * dc;
          if (!inB(lr, lc)) continue;
          const mid = board[mr][mc];
          if (mid && mid.p !== p && !taken.includes(sq(mr, mc)) && !board[lr][lc]) {
            extended = true;
            dfs(lr, lc, [...taken, sq(mr, mc)], [...path, sq(lr, lc)]);
          }
        } else {
          let mr = rr + dr, mc = cc + dc;
          while (inB(mr, mc) && !board[mr][mc]) { mr += dr; mc += dc; }
          if (!inB(mr, mc)) continue;
          const mid = board[mr][mc];
          if (mid.p === p || taken.includes(sq(mr, mc))) continue; // une pièce déjà prise bloque le passage
          let lr = mr + dr, lc = mc + dc;
          while (inB(lr, lc) && !board[lr][lc]) {
            extended = true;
            dfs(lr, lc, [...taken, sq(mr, mc)], [...path, sq(lr, lc)]);
            lr += dr; lc += dc;
          }
        }
      }
      if (!extended && taken.length) found.push({ from: sq(r, c), path, cap: taken });
    })(r, c, [], []);
    board[r][c] = pc;
    caps.push(...found);

    // Déplacements simples
    for (const [dr, dc] of DIRS) {
      if (!pc.k) {
        if (dr !== (p === 0 ? -1 : 1)) continue;
        if (inB(r + dr, c + dc) && !board[r + dr][c + dc]) simple.push({ from: sq(r, c), path: [sq(r + dr, c + dc)], cap: [] });
      } else {
        let rr = r + dr, cc = c + dc;
        while (inB(rr, cc) && !board[rr][cc]) { simple.push({ from: sq(r, c), path: [sq(rr, cc)], cap: [] }); rr += dr; cc += dc; }
      }
    }
  }
  if (caps.length) {
    const max = Math.max(...caps.map(m => m.cap.length));
    return caps.filter(m => m.cap.length === max);
  }
  return simple;
}

module.exports = {
  id: 'dames', name: 'Dames', emoji: '⚫', players: 2,
  tagline: 'Règles internationales 10×10',
  init(first = 0) {
    const board = Array.from({ length: N }, (_, r) => Array.from({ length: N }, (_, c) => {
      if ((r + c) % 2 === 0) return null;
      if (r <= 3) return { p: 1, k: false };
      if (r >= 6) return { p: 0, k: false };
      return null;
    }));
    return { board, turn: first, moves: legalMoves(board, first), last: null, quiet: 0, winner: null, draw: false };
  },
  move(s, p, { i }) {
    const m = s.moves[i];
    if (!m) return 'Coup invalide';
    const fr = Math.floor(m.from / N), fc = m.from % N;
    const to = m.path[m.path.length - 1], tr = Math.floor(to / N), tc = to % N;
    const pc = s.board[fr][fc];
    s.board[fr][fc] = null;
    for (const x of m.cap) s.board[Math.floor(x / N)][x % N] = null;
    if (!pc.k && tr === (p === 0 ? 0 : N - 1)) pc.k = true; // promotion
    s.board[tr][tc] = pc;
    s.last = m;
    // 25 coups de dames de chaque côté sans prise ni mouvement de pion = nulle
    s.quiet = pc.k && !m.cap.length ? s.quiet + 1 : 0;
    const next = 1 - p;
    s.moves = legalMoves(s.board, next);
    if (!s.moves.length) s.winner = p;
    else if (s.quiet >= 50) s.draw = true;
    else s.turn = next;
    if (m.cap.length >= 3) return { say: `💥 Rafle de ${m.cap.length} pions par {${p}} !` };
  },
};
