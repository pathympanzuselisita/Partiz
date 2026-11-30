// Pipopipette (jeu des petits carrés) — grille de 4x4 carrés, 2 joueurs
// Celui qui ferme un carré le gagne et rejoue.
const N = 4;
module.exports = {
  id: 'pipopipette', name: 'Pipopipette', emoji: '🔲', players: 2,
  init: (first = 0) => ({
    n: N,
    h: Array.from({ length: N + 1 }, () => Array(N).fill(null)), // traits horizontaux
    v: Array.from({ length: N }, () => Array(N + 1).fill(null)), // traits verticaux
    boxes: Array.from({ length: N }, () => Array(N).fill(null)),
    score: [0, 0], turn: first, winner: null, draw: false,
  }),
  move(s, p, { kind, r, c }) {
    const grid = kind === 'h' ? s.h : kind === 'v' ? s.v : null;
    if (!grid || !Number.isInteger(r) || !Number.isInteger(c) || !grid[r] || grid[r][c] !== null || c >= grid[r].length || c < 0) return 'Trait invalide';
    grid[r][c] = p;
    let closed = 0;
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      if (s.boxes[i][j] === null && s.h[i][j] !== null && s.h[i + 1][j] !== null && s.v[i][j] !== null && s.v[i][j + 1] !== null) {
        s.boxes[i][j] = p; s.score[p]++; closed++;
      }
    }
    if (s.score[0] + s.score[1] === N * N) {
      if (s.score[0] === s.score[1]) s.draw = true; else s.winner = s.score[0] > s.score[1] ? 0 : 1;
    } else if (!closed) s.turn = 1 - p;
  },
};
