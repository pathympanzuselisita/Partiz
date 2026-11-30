// Billard « 8 » — 1 contre 1, ou 2 contre 2 (équipes : joueurs 0 et 2 contre 1 et 3, on joue chacun son tour). La physique est simulée par le serveur,
// qui envoie les positions image par image pour que tout le monde voie le même coup.
// Pleines (1-7) contre rayées (9-15) ; la noire (8) en dernier.
const W = 1000, H = 500, R = 11;
const POCKETS = [
  [-6, -6, 30], [W / 2, -14, 27], [W + 6, -6, 30],
  [-6, H + 6, 30], [W / 2, H + 14, 27], [W + 6, H + 6, 30],
];
const FRICTION = 0.988, SUB = 4, MAX_STEPS = 2500;
const RACK = [1, 9, 2, 10, 8, 3, 11, 4, 12, 5, 6, 13, 14, 7, 15];

const isSolid = n => n >= 1 && n <= 7;
const isStripe = n => n >= 9 && n <= 15;
const groupOf = n => (isSolid(n) ? 'pleines' : isStripe(n) ? 'rayées' : null);
const r1 = x => Math.round(x * 10) / 10;

function rack() {
  const balls = [{ n: 0, x: 250, y: H / 2, vx: 0, vy: 0, in: false }];
  let k = 0;
  for (let row = 0; row < 5; row++) for (let i = 0; i <= row; i++) {
    balls.push({ n: RACK[k++], x: 700 + row * (R * 2 * 0.875), y: H / 2 + (i - row / 2) * (R * 2 + 0.6), vx: 0, vy: 0, in: false });
  }
  return balls;
}

// spin > 0 : coulé (la blanche continue après le choc) ; spin < 0 : rétro (elle revient en arrière)
function simulate(balls, spin = 0) {
  const frames = [];
  const pocketed = [];
  const sounds = [];
  const sound = (kind, v) => { if (sounds.length < 400 && v > 0.15) sounds.push([frames.length, kind, Math.round(Math.min(1, v / 25) * 100) / 100]); };
  let firstHit = null;
  const c0 = balls[0], sp0 = Math.hypot(c0.vx, c0.vy) || 1, dir = { x: c0.vx / sp0, y: c0.vy / sp0 };
  let spinUsed = false;
  const snap = () => frames.push(balls.flatMap(b => (b.in ? [-1, -1] : [r1(b.x), r1(b.y)])));
  for (let step = 0; step < MAX_STEPS; step++) {
    for (let s = 0; s < SUB; s++) {
      for (const b of balls) if (!b.in) { b.x += b.vx / SUB; b.y += b.vy / SUB; }
      // Collisions entre billes
      for (let i = 0; i < balls.length; i++) for (let j = i + 1; j < balls.length; j++) {
        const a = balls[i], b = balls[j];
        if (a.in || b.in) continue;
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
        if (d >= 2 * R || d === 0) continue;
        const nx = dx / d, ny = dy / d;
        const rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
        const overlap = (2 * R - d) / 2;
        a.x -= nx * overlap; a.y -= ny * overlap; b.x += nx * overlap; b.y += ny * overlap;
        if (rel <= 0) continue;
        sound(0, rel);
        if (firstHit === null && (a.n === 0 || b.n === 0)) firstHit = a.n === 0 ? b.n : a.n;
        const imp = rel * 0.97;
        a.vx -= imp * nx; a.vy -= imp * ny; b.vx += imp * nx; b.vy += imp * ny;
        // L'effet agit au premier choc de la blanche
        if (!spinUsed && spin && (a.n === 0 || b.n === 0)) {
          spinUsed = true;
          const cue = a.n === 0 ? a : b, k = spin * rel * 0.75;
          cue.vx += dir.x * k; cue.vy += dir.y * k;
        }
      }
      // Poches puis bandes
      for (const b of balls) {
        if (b.in) continue;
        if (POCKETS.some(([px, py, pr]) => Math.hypot(b.x - px, b.y - py) < pr)) {
          sound(2, 25); b.in = true; b.vx = b.vy = 0; pocketed.push(b.n); continue;
        }
        if (b.x < R) { b.x = R; if (b.vx < 0) sound(1, -b.vx); b.vx = Math.abs(b.vx) * 0.8; }
        if (b.x > W - R) { b.x = W - R; if (b.vx > 0) sound(1, b.vx); b.vx = -Math.abs(b.vx) * 0.8; }
        if (b.y < R) { b.y = R; if (b.vy < 0) sound(1, -b.vy); b.vy = Math.abs(b.vy) * 0.8; }
        if (b.y > H - R) { b.y = H - R; if (b.vy > 0) sound(1, b.vy); b.vy = -Math.abs(b.vy) * 0.8; }
      }
    }
    let moving = false;
    for (const b of balls) {
      b.vx *= FRICTION; b.vy *= FRICTION;
      if (Math.hypot(b.vx, b.vy) < 0.04) b.vx = b.vy = 0; else moving = true;
    }
    snap();
    if (!moving) break;
  }
  return { frames, pocketed, firstHit, sounds };
}

function freeSpot(balls, x, y) {
  return x >= R && x <= W - R && y >= R && y <= H - R && balls.every(b => b.in || b.n === 0 || Math.hypot(b.x - x, b.y - y) >= 2 * R + 0.5);
}

const make = ({ id, name, players, tagline, teams = false }) => ({
  id, name, emoji: '🎱', players, teams,
  tagline,
  W, H, R,
  init: (first = 0, n = players) => ({
    n, teams,
    balls: rack().map(({ n, x, y, in: i }) => ({ n, x, y, in: i })),
    groups: [null, null], turn: first, ballInHand: true, broke: false,
    shot: null, msg: 'Casse ! Tu peux déplacer la blanche derrière la ligne, puis vise et tire.', winner: null, winners: null, draw: false,
  }),
  move(s, p, mv) {
    const n = s.n || 2, team = p % 2, nextP = (p + 1) % n;
    const teamOf = t => Array.from({ length: n }, (_, i) => i).filter(i => i % 2 === t);
    const win = t => { s.winners = teamOf(t); s.winner = s.winners.includes(p) ? p : s.winners[0]; };
    const cue = s.balls[0];
    if (mv.type === 'place') {
      if (!s.ballInHand) return 'Tu ne peux pas déplacer la blanche.';
      const x = +mv.x, y = +mv.y;
      if (!Number.isFinite(x) || !Number.isFinite(y)) return 'Position invalide';
      if (!s.broke && x > 250) return 'Pour la casse, place la blanche à gauche de la ligne.';
      if (!freeSpot(s.balls, x, y)) return 'Emplacement occupé';
      cue.x = x; cue.y = y; cue.in = false; s.shot = null;
      return;
    }
    if (mv.type !== 'shoot') return 'Action inconnue';
    if (cue.in) return 'Place d\'abord la bille blanche.';
    const angle = +mv.angle, power = Math.min(1, Math.max(0.03, +mv.power));
    const spin = Math.max(-1, Math.min(1, +mv.spin || 0));
    if (!Number.isFinite(angle) || !Number.isFinite(power)) return 'Tir invalide';

    const myGroup = s.groups[team];
    const left = g => s.balls.filter(b => !b.in && groupOf(b.n) === g).length;
    const onEight = myGroup && left(myGroup) === 0;

    const sim = s.balls.map(b => ({ ...b, vx: 0, vy: 0 }));
    const speed = 1.5 + power * 30;
    sim[0].vx = Math.cos(angle) * speed; sim[0].vy = Math.sin(angle) * speed;
    const { frames, pocketed, firstHit, sounds } = simulate(sim, spin);
    s.balls = sim.map(({ n, x, y, in: i }) => ({ n, x: r1(x), y: r1(y), in: i }));
    s.shot = { id: (s.shot?.id || 0) + Math.floor(Math.random() * 1e6) + 1, frames, angle, by: p, power, sounds };
    s.ballInHand = false;
    s.broke = true;

    const opp = 1 - team;
    const cueIn = pocketed.includes(0);
    let foul = null;
    if (cueIn) foul = 'la blanche est tombée';
    else if (firstHit === null) foul = 'aucune bille touchée';
    else if (onEight && firstHit !== 8) foul = 'il fallait toucher la noire en premier';
    else if (myGroup && !onEight && groupOf(firstHit) !== myGroup) foul = 'mauvaise bille touchée en premier';
    else if (!myGroup && firstHit === 8) foul = 'la noire touchée en premier';

    if (pocketed.includes(8)) {
      if (onEight && !foul) { win(team); s.msg = '🎱 Noire empochée, victoire !'; }
      else { win(opp); s.msg = '💀 Noire empochée trop tôt (ou avec une faute) : partie perdue !'; }
      return { say: s.msg.replace('victoire', 'victoire de {' + s.winner + '}') };
    }

    const potted = pocketed.filter(n => n !== 0);
    if (!myGroup && !foul && potted.length) {
      const g = groupOf(potted[0]);
      s.groups[team] = g; s.groups[opp] = g === 'pleines' ? 'rayées' : 'pleines';
    }
    const mine = s.groups[team];
    const scoredOwn = potted.some(n => (mine ? groupOf(n) === mine : true));

    if (foul) {
      s.turn = nextP; s.ballInHand = true;
      if (cueIn) { s.balls[0].in = true; }
      s.msg = `Faute : ${foul}. Bille en main pour l'adversaire.`;
      return { say: `⚠️ Faute de {${p}} : ${foul}.` };
    }
    if (scoredOwn) {
      s.msg = potted.length > 1 ? `${potted.length} billes empochées, rejoue !` : 'Bille empochée, rejoue !';
      if (!myGroup && s.groups[team]) return { say: n > 2 ? `L'équipe de {${p}} joue les ${s.groups[team]}, l'autre les ${s.groups[opp]}.` : `{${p}} joue les ${s.groups[team]}, {${nextP}} les ${s.groups[opp]}.` };
      return;
    }
    s.turn = nextP;
    s.msg = potted.length ? 'Bille adverse empochée. Au suivant !' : 'Rien d\'empoché. Au suivant !';
  },
});

module.exports = make({ id: 'billard', name: 'Billard', players: 2, tagline: 'Pleines contre rayées' });
module.exports.make = make;
