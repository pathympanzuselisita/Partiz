// Le Menteur — de 2 à 6 joueurs.
// À tour de rôle, on pose face cachée 1 à 4 cartes en annonçant la valeur demandée (As, 2, 3… Roi, puis on recommence).
// N'importe qui peut crier « Menteur ! » : si l'annonce était fausse, le menteur ramasse le tas, sinon c'est l'accusateur.
const { shuffle } = require('./cards');
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'V', 'D', 'R'];
const RANK_NAMES = ['As', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'Valet', 'Dame', 'Roi'];
const SUITS = ['♠', '♥', '♦', '♣'];

const plural = (k, r) => `${k} × ${RANK_NAMES[r]}`;

module.exports = {
  id: 'menteur', name: 'Le Menteur', emoji: '🤥', minPlayers: 2, maxPlayers: 6, anyTurn: true,
  tagline: 'Bluffe ou démasque les menteurs',
  RANK_NAMES,
  init(first = 0, n = 2) {
    let id = 0;
    const deck = shuffle(SUITS.flatMap(s => RANKS.map((_, r) => ({ id: id++, r, s }))));
    const hands = Array.from({ length: n }, () => []);
    deck.forEach((c, i) => hands[(first + i) % n].push(c));
    return { n, hands, pile: [], rank: 0, turn: first, pending: null, reveal: null, winner: null, draw: false, seq: 0, events: [] };
  },
  view(s, me) {
    return {
      n: s.n, turn: s.turn, rank: s.rank, counts: s.hands.map(h => h.length), hand: s.hands[me] || [],
      pileCount: s.pile.length,
      pending: s.pending && { p: s.pending.p, count: s.pending.cards.length, rank: s.pending.rank, lastCards: s.hands[s.pending.p].length === 0 },
      reveal: s.reveal, winner: s.winner, draw: s.draw, seq: s.seq, events: s.events,
    };
  },
  move(s, p, mv) {
    if (mv.type === 'challenge') {
      const pd = s.pending;
      if (!pd) return 'Il n\'y a rien à contester.';
      if (pd.p === p) return 'Tu ne peux pas t\'accuser toi-même !';
      const liar = pd.cards.some(c => c.r !== pd.rank);
      const loser = liar ? pd.p : p;
      const taken = s.pile.length;
      s.hands[loser].push(...s.pile);
      s.pile = [];
      s.pending = null;
      s.reveal = { by: p, target: pd.p, cards: pd.cards, rank: pd.rank, liar, loser, taken };
      s.seq++; s.events = [{ type: 'challenge', by: p, target: pd.p, liar, loser, taken }];
      if (!liar && s.hands[pd.p].length === 0) s.winner = pd.p;
      return { say: liar
        ? `🤥 {${p}} crie « Menteur ! »… et a raison ! {${pd.p}} ramasse ${taken} carte${taken > 1 ? 's' : ''}.`
        : `😇 {${p}} crie « Menteur ! »… mais {${pd.p}} disait vrai ! {${p}} ramasse ${taken} carte${taken > 1 ? 's' : ''}.` };
    }
    if (p !== s.turn) return "Ce n'est pas ton tour !";
    if (mv.type === 'accept') {
      if (!s.pending || s.hands[s.pending.p].length) return 'Rien à accepter.';
      s.winner = s.pending.p;
      return;
    }
    if (mv.type !== 'play') return 'Action inconnue';
    if (s.pending && s.hands[s.pending.p].length === 0) return 'Son ou ses dernières cartes : crois-le ou accuse-le !';
    const ids = Array.isArray(mv.ids) ? [...new Set(mv.ids)] : [];
    if (ids.length < 1 || ids.length > 4) return 'Pose entre 1 et 4 cartes.';
    const hand = s.hands[p];
    const cards = ids.map(id => hand.find(c => c.id === id));
    if (cards.some(c => !c)) return 'Carte introuvable';
    s.hands[p] = hand.filter(c => !ids.includes(c.id));
    s.pile.push(...cards);
    s.pending = { p, cards, rank: s.rank };
    s.reveal = null;
    s.seq++; s.events = [{ type: 'play', p, n: cards.length, rank: s.rank }];
    const said = plural(cards.length, s.rank);
    s.rank = (s.rank + 1) % 13;
    s.turn = (p + 1) % s.n;
    return { say: `{${p}} pose ${said}` + (s.hands[p].length === 0 ? ' — ses dernières cartes !' : '') };
  },
};
