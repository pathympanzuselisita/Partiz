// Couleurs Folles — jeu de défausse de 2 à 6 joueurs.
// Pose une carte de la même couleur ou de la même valeur. Premier à vider sa main gagne.
const { shuffle, next } = require('./cards');
const COLORS = ['r', 'j', 'v', 'b'];
const NAMES = { r: 'rouge', j: 'jaune', v: 'vert', b: 'bleu' };

function newDeck(id = 0) {
  const d = [];
  for (const c of COLORS) {
    d.push({ id: id++, c, v: '0' });
    for (const v of ['1', '2', '3', '4', '5', '6', '7', '8', '9', '+2', 'sens', 'passe']) {
      d.push({ id: id++, c, v }, { id: id++, c, v });
    }
  }
  for (let i = 0; i < 4; i++) d.push({ id: id++, c: 'w', v: 'joker' }, { id: id++, c: 'w', v: '+4' });
  return shuffle(d);
}

// Pioche infinie : quand elle est vide, on ouvre un nouveau paquet mélangé
function draw(s, p, k) {
  const got = [];
  for (let i = 0; i < k; i++) {
    if (!s.deck.length) { s.deck = newDeck(s.nextId); s.nextId += s.deck.length; }
    const card = s.deck.pop(); s.hands[p].push(card); got.push(card);
  }
  return got;
}
const ev = (s, e) => s.events.push(e);

const playable = (s, card) => card.c === 'w' || card.c === s.color || card.v === s.discard[s.discard.length - 1].v;

module.exports = {
  id: 'couleurs', name: 'Couleurs Folles', emoji: '🌈', minPlayers: 2, maxPlayers: 6, anyTurn: false,
  tagline: 'Jeu de cartes : vide ta main en premier',
  init(first = 0, n = 2) {
    const s = { n, deck: newDeck(), nextId: 108, discard: [], hands: Array.from({ length: n }, () => []), turn: first, dir: 1, color: null, drawn: null, last: null, winner: null, draw: false, seq: 0, events: [] };
    for (let i = 0; i < 7; i++) for (let p = 0; p < n; p++) draw(s, p, 1);
    // La première carte retournée doit être un chiffre
    let i = s.deck.findIndex(c => /^\d$/.test(c.v));
    s.discard.push(s.deck.splice(i, 1)[0]);
    s.color = s.discard[0].c;
    return s;
  },
  view(s, me) {
    return {
      n: s.n, turn: s.turn, dir: s.dir, color: s.color, top: s.discard[s.discard.length - 1],
      pile: s.discard.slice(-4), seq: s.seq, events: s.events,
      counts: s.hands.map(h => h.length), hand: s.hands[me] || [],
      drawn: me === s.turn ? s.drawn : null, last: s.last, winner: s.winner, draw: s.draw,
      playable: me === s.turn && s.winner === null ? (s.hands[me] || []).filter(c => (s.drawn === null || c.id === s.drawn) && playable(s, c)).map(c => c.id) : [],
    };
  },
  move(s, p, mv) {
    const hand = s.hands[p];
    const fresh = () => { s.seq++; s.events = []; };
    if (mv.type === 'draw') {
      if (s.drawn !== null) return 'Tu as déjà pioché : joue la carte ou passe.';
      fresh();
      const [card] = draw(s, p, 1);
      ev(s, { type: 'draw', p, n: 1 });
      if (card && playable(s, card)) { s.drawn = card.id; s.last = { p, txt: 'pioche une carte' }; return; }
      s.last = { p, txt: 'pioche et passe' };
      ev(s, { type: 'pass', p });
      s.turn = next(s, p);
      return;
    }
    if (mv.type === 'pass') {
      if (s.drawn === null) return 'Pioche d\'abord une carte.';
      fresh();
      s.drawn = null; s.last = { p, txt: 'passe' }; s.turn = next(s, p);
      ev(s, { type: 'pass', p });
      return;
    }
    if (mv.type !== 'play') return 'Action inconnue';
    const idx = hand.findIndex(c => c.id === mv.id);
    if (idx === -1) return 'Carte introuvable';
    const card = hand[idx];
    if (s.drawn !== null && card.id !== s.drawn) return 'Tu ne peux jouer que la carte piochée.';
    if (!playable(s, card)) return 'Cette carte ne peut pas être posée.';
    if (card.c === 'w' && !COLORS.includes(mv.color)) return 'Choisis une couleur.';
    fresh();
    hand.splice(idx, 1);
    s.discard.push(card);
    if (s.discard.length > 30) s.discard.splice(0, s.discard.length - 30);
    ev(s, { type: 'play', p, card, color: card.c === 'w' ? mv.color : null });
    s.color = card.c === 'w' ? mv.color : card.c;
    s.drawn = null;
    s.last = { p, card, txt: card.c === 'w' ? `pose ${card.v === '+4' ? 'un +4' : 'un joker'} et choisit ${NAMES[s.color]}` : 'pose une carte' };
    if (!hand.length) { s.winner = p; return; }
    if (hand.length === 1) ev(s, { type: 'last', p });

    let say = hand.length === 1 ? `🔔 {${p}} n'a plus qu'une carte !` : null;
    let skip = 1;
    if (card.v === 'passe') { skip = 2; ev(s, { type: 'skip', p: next(s, p) }); }
    if (card.v === 'sens') { s.dir *= -1; ev(s, { type: 'reverse', dir: s.dir }); if (s.n === 2) skip = 2; }
    if (card.v === '+2' || card.v === '+4') {
      const victim = next(s, p);
      draw(s, victim, card.v === '+2' ? 2 : 4);
      ev(s, { type: 'draw', p: victim, n: card.v === '+2' ? 2 : 4, penalty: true });
      ev(s, { type: 'skip', p: victim });
      say = (say ? say + ' ' : '') + `{${victim}} pioche ${card.v === '+2' ? 2 : 4} cartes et passe son tour.`;
      skip = 2;
    }
    s.turn = next(s, p, skip);
    if (say) return { say };
  },
};
