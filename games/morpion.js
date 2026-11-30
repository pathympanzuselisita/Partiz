// Morpion (3x3) — 2 joueurs
const LINES = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
module.exports = {
  id: 'morpion', name: 'Morpion', emoji: '❌', players: 2,
  init: (first = 0) => ({ board: Array(9).fill(null), turn: first, winner: null, draw: false, line: null }),
  move(s, p, { cell }) {
    if (!Number.isInteger(cell) || cell < 0 || cell > 8 || s.board[cell] !== null) return 'Case invalide';
    s.board[cell] = p;
    const l = LINES.find(([a, b, c]) => s.board[a] === p && s.board[b] === p && s.board[c] === p);
    if (l) { s.winner = p; s.line = l; }
    else if (s.board.every(c => c !== null)) s.draw = true;
    else s.turn = 1 - p;
  },
};
