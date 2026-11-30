// Puissance 4 (7 colonnes x 6 lignes) — 2 joueurs
const W = 7, H = 6;
function winLine(b, r, c, p) {
  for (const [dr, dc] of [[0,1],[1,0],[1,1],[1,-1]]) {
    const cells = [[r, c]];
    for (const sgn of [1, -1]) {
      let rr = r + dr * sgn, cc = c + dc * sgn;
      while (rr >= 0 && rr < H && cc >= 0 && cc < W && b[rr][cc] === p) { cells.push([rr, cc]); rr += dr * sgn; cc += dc * sgn; }
    }
    if (cells.length >= 4) return cells;
  }
  return null;
}
module.exports = {
  id: 'puissance4', name: 'Puissance 4', emoji: '🔴', players: 2,
  init: (first = 0) => ({ board: Array.from({ length: H }, () => Array(W).fill(null)), turn: first, winner: null, draw: false, line: null, last: null }),
  move(s, p, { col }) {
    if (!Number.isInteger(col) || col < 0 || col >= W) return 'Colonne invalide';
    let r = H - 1;
    while (r >= 0 && s.board[r][col] !== null) r--;
    if (r < 0) return 'Colonne pleine';
    s.board[r][col] = p; s.last = [r, col];
    const l = winLine(s.board, r, col, p);
    if (l) { s.winner = p; s.line = l; }
    else if (s.board[0].every(c => c !== null)) s.draw = true;
    else s.turn = 1 - p;
  },
};
