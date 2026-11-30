// Loup-Garou — de 5 à 12 joueurs (rôles repris des « Loups de Brumeval », plus Garde, Pyromane et Assassin).
// La nuit se joue rôle par rôle, chacun avec un chrono :
//   Cupidon (1re nuit), Voyante, Garde, Loups, Assassin, Pyromane, Sorcière.
// Le jour : débat, puis vote du village. Le serveur appelle timer() quand le chrono d'une étape est écoulé.
const { shuffle } = require('./cards');

const ROLES = {
  loup: { name: 'Loup-Garou', icon: '🐺', team: 'loups', desc: 'Chaque nuit, la meute choisit une victime. Le jour, fais-toi passer pour un villageois !' },
  villageois: { name: 'Villageois', icon: '🧑‍🌾', team: 'village', desc: 'Aucun pouvoir, mais ta voix compte : débats, démasque les loups et vote pour les éliminer.' },
  voyante: { name: 'Voyante', icon: '🔮', team: 'village', desc: 'Chaque nuit, découvre le vrai rôle d’un joueur.' },
  sorciere: { name: 'Sorcière', icon: '🧪', team: 'village', desc: 'Une potion de vie pour sauver la victime des loups, une potion de mort pour éliminer quelqu’un. Chacune ne sert qu’une fois.' },
  garde: { name: 'Garde', icon: '🛡️', team: 'village', desc: 'Chaque nuit, protège un joueur de toutes les morts de la nuit. Jamais le même joueur deux nuits de suite.' },
  chasseur: { name: 'Chasseur', icon: '🏹', team: 'village', desc: 'Si tu meurs, tu tires une dernière balle et emportes quelqu’un avec toi.' },
  cupidon: { name: 'Cupidon', icon: '💘', team: 'village', desc: 'La première nuit, désigne deux amoureux. Si l’un meurt, l’autre meurt de chagrin. S’ils sont les deux derniers, ils gagnent ensemble.' },
  petitefille: { name: 'Petite Fille', icon: '👧', team: 'village', desc: 'Pendant le tour des loups, entrouvre ton rideau pour lire la meute (sans savoir qui parle) et peut-être reconnaître un loup… mais les loups voient le rideau bouger et peuvent te repérer !' },
  assassin: { name: 'Assassin', icon: '🗡️', team: 'solo', desc: 'Tu gagnes seul. Chaque nuit, tu tues quelqu’un (la Sorcière ne peut pas le sauver, le Garde si). Les loups ne peuvent pas te dévorer.' },
  pyromane: { name: 'Pyromane', icon: '🔥', team: 'solo', desc: 'Tu gagnes seul. Chaque nuit, arrose d’huile 1 ou 2 joueurs… ou allume ton briquet (une seule fois) : tous les arrosés brûlent.' },
};
// Ordre de priorité quand il n'y a pas de place pour tous les rôles
const SPECIAL = ['voyante', 'sorciere', 'garde', 'chasseur', 'cupidon', 'petitefille', 'assassin', 'pyromane'];
const SOLO = ['assassin', 'pyromane'];
const NIGHT_ORDER = ['cupidon', 'voyante', 'garde', 'loups', 'assassin', 'pyromane', 'sorciere'];
const MAX_NIGHTS = 20;
// Petite Fille : risque d'être repérée (20 % la 1re fois, +15 % à chaque nuit d'espionnage), chance de reconnaître un loup
const PEEK_RISK = k => Math.min(0.8, 0.2 + 0.15 * k);
const PEEK_GLIMPSE = 0.3;
// LG_SPEED (ex. 0.2) accélère les parties pour les tests.
const SPEED = Math.max(0.05, Math.min(1, +process.env.LG_SPEED || 1));
const now = () => Date.now();

// ---------- Réglages de l'hôte ----------
const DEFAULTS = { wolves: 0, roles: Object.fromEntries(SPECIAL.map(r => [r, true])), durations: { step: 25, day: 75, vote: 40 } };
const LIMITS = { step: [10, 60], day: [20, 240], vote: [15, 120] };
function sanitizeSettings(x = {}) {
  const st = JSON.parse(JSON.stringify(DEFAULTS));
  if (Number.isInteger(x.wolves)) st.wolves = Math.max(0, Math.min(4, x.wolves));
  if (x.roles && typeof x.roles === 'object') for (const r of SPECIAL) if (r in x.roles) st.roles[r] = !!x.roles[r];
  if (x.durations) for (const k of Object.keys(LIMITS)) {
    const v = Math.round(+x.durations[k]);
    if (Number.isFinite(v)) st.durations[k] = Math.max(LIMITS[k][0], Math.min(LIMITS[k][1], v));
  }
  return st;
}
const autoWolves = n => Math.max(1, Math.floor(n / 4));
function composition(n, settings) {
  const st = sanitizeSettings(settings);
  const wolves = Math.max(1, Math.min(n - 1, st.wolves || autoWolves(n)));
  const list = Array(wolves).fill('loup');
  for (const r of SPECIAL) if (st.roles[r] && list.length < n) list.push(r);
  while (list.length < n) list.push('villageois');
  return list;
}

const isWolf = (s, i) => s.roles[i] === 'loup';
const isSolo = (s, i) => SOLO.includes(s.roles[i]);
const alive = s => s.roles.map((_, i) => i).filter(i => s.alive[i]);
const holder = (s, role) => s.roles.findIndex((r, i) => r === role && s.alive[i]);
const log = (s, txt, kind = 'info') => { s.log.push({ txt, kind, at: now() }); if (s.log.length > 60) s.log.shift(); };
const priv = (s, p, txt) => { (s.priv[p] ||= []).push({ txt, at: now() }); };
const nameOf = i => `{${i}}`; // remplacé par le pseudo côté serveur / client

// ---------- Déroulement ----------
function nightSteps(s) {
  return NIGHT_ORDER.filter(step => {
    if (step === 'loups') return true;
    if (step === 'cupidon') return s.night === 1 && holder(s, 'cupidon') !== -1;
    if (step === 'sorciere') return holder(s, 'sorciere') !== -1 && (s.potions.life || s.potions.death);
    return holder(s, step) !== -1;
  });
}
function startNight(s) {
  s.phase = 'night'; s.night++;
  Object.assign(s, { victim: null, saved: false, poisoned: null, guarded: null, stabbed: null, ignite: false });
  if (s.night > MAX_NIGHTS) {
    s.phase = 'end'; s.draw = true; s.deadline = null; s.seq++; s.revealed = s.roles.map(() => true);
    log(s, '🥱 Après 20 nuits, le village s’épuise… Match nul !', 'end');
    return;
  }
  s.steps = nightSteps(s);
  log(s, `🌙 La nuit ${s.night} tombe sur le village. Tout le monde s'endort…`, 'phase');
  goStep(s, s.steps[0]);
}
function goStep(s, step) {
  s.step = step; s.deadline = now() + s.T.step; s.wolfVotes = {}; s.seq++;
}
// Fin du tour des loups : la Petite Fille qui a espionné est-elle repérée ? a-t-elle reconnu un loup ?
function resolvePeek(s) {
  const pf = holder(s, 'petitefille');
  if (pf === -1 || !s.peek.open) { s.peek.open = false; return; }
  const risk = PEEK_RISK(s.peek.count);
  s.peek.count++; s.peek.open = false;
  const wolves = alive(s).filter(i => isWolf(s, i));
  const unknown = wolves.filter(w => !s.seen[pf]?.[w]);
  if (unknown.length && Math.random() < PEEK_GLIMPSE) {
    const w = unknown[Math.floor(Math.random() * unknown.length)];
    (s.seen[pf] ||= {})[w] = true;
    priv(s, pf, `👀 Par la fente du rideau, tu as reconnu ${nameOf(w)} : c'est un Loup-Garou !`);
  }
  if (!s.spotted && Math.random() < risk) {
    s.spotted = true;
    priv(s, pf, '😱 Un loup t’a vue derrière ton rideau ! La meute sait maintenant qui tu es…');
    wolves.forEach(w => { priv(s, w, `👀 La meute a repéré la Petite Fille derrière son rideau : c'est ${nameOf(pf)} !`); (s.seen[w] ||= {})[pf] = true; });
  }
}
function nextStep(s) {
  if (s.step === 'loups') resolvePeek(s);
  const i = s.steps.indexOf(s.step);
  if (i + 1 < s.steps.length) goStep(s, s.steps[i + 1]);
  else dawn(s);
}
function kill(s, i, cause) {
  if (!s.alive[i]) return;
  s.alive[i] = false; s.revealed[i] = true;
  s.deaths.push({ p: i, cause, role: s.roles[i] });
  const R = ROLES[s.roles[i]];
  const how = {
    loups: 'a été dévoré(e) par les loups 🐺', poison: 'a été empoisonné(e) 🧪', vote: 'a été éliminé(e) par le village ⚖️',
    chasseur: 'a été abattu(e) par le Chasseur 🏹', chagrin: 'meurt de chagrin 💔', assassin: 'a été poignardé(e) 🗡️', feu: 'a péri dans les flammes 🔥',
  }[cause];
  log(s, `💀 ${nameOf(i)} ${how}. C'était ${R.icon} ${R.name}.`, 'death');
  if (s.roles[i] === 'chasseur') s.hunterQueue.push(i);
  if (s.lovers && s.lovers.includes(i)) {
    const other = s.lovers.find(x => x !== i);
    if (s.alive[other]) kill(s, other, 'chagrin');
  }
}
// Réveil : toutes les attaques de la nuit, sauf le joueur protégé par le Garde
function dawn(s) {
  s.deaths = [];
  s.step = null;
  const attacks = [];
  if (s.victim !== null && !s.saved) attacks.push([s.victim, 'loups']);
  if (s.poisoned !== null) attacks.push([s.poisoned, 'poison']);
  if (s.stabbed !== null) attacks.push([s.stabbed, 'assassin']);
  if (s.ignite) for (const i of s.doused) if (s.alive[i]) attacks.push([i, 'feu']);
  if (s.ignite) s.doused = [];
  let protectedOnce = false;
  for (const [i, cause] of attacks) {
    if (i === s.guarded) { protectedOnce = true; continue; }
    kill(s, i, cause);
  }
  if (!s.deaths.length) log(s, protectedOnce ? '☀️ Le jour se lève… le Garde a veillé : personne n’est mort cette nuit ! 🛡️' : '☀️ Le jour se lève… et miracle, personne n’est mort cette nuit !', 'phase');
  else log(s, '☀️ Le jour se lève sur le village…', 'phase');
  s.after = 'day';
  continueAfterDeaths(s);
}
function continueAfterDeaths(s) {
  if (checkWin(s)) return;
  const h = s.hunterQueue.shift();
  if (h !== undefined) {
    s.phase = 'hunter'; s.hunter = h; s.deadline = now() + s.T.hunter; s.seq++;
    log(s, `🏹 ${nameOf(h)} était le Chasseur : il tire une dernière balle !`, 'phase');
    return;
  }
  s.hunter = null;
  if (s.after === 'day') startDay(s); else startNight(s);
}
function startDay(s) {
  s.phase = 'day'; s.deadline = now() + s.T.day; s.skip = []; s.seq++;
  log(s, `💬 Jour ${s.night} : débattez ! Qui sont les coupables ?`, 'phase');
}
function startVote(s) {
  s.phase = 'vote'; s.deadline = now() + s.T.vote; s.votes = {}; s.seq++;
  log(s, '⚖️ Le conseil du village commence : votez pour éliminer un suspect.', 'phase');
}
function resolveVote(s) {
  const tally = {};
  for (const t of Object.values(s.votes)) tally[t] = (tally[t] || 0) + 1;
  const ranked = Object.entries(tally).sort((a, b) => b[1] - a[1]);
  s.deaths = [];
  if (!ranked.length) log(s, '🤷 Personne n’a voté : aucune élimination.', 'info');
  else if (ranked[1] && ranked[1][1] === ranked[0][1]) log(s, '⚖️ Égalité ! Le village n’arrive pas à se décider : personne n’est éliminé.', 'info');
  else kill(s, +ranked[0][0], 'vote');
  s.after = 'night';
  continueAfterDeaths(s);
}
function checkWin(s) {
  const a = alive(s), w = a.filter(i => isWolf(s, i)).length, solos = a.filter(i => isSolo(s, i));
  const all = s.roles.map((_, i) => i);
  let winners = null, msg = null;
  if (!a.length) { s.draw = true; msg = '🪦 Tout le monde est mort… personne ne gagne.'; }
  else if (s.lovers && a.length === 2 && s.lovers.every(i => s.alive[i]) && ROLES[s.roles[s.lovers[0]]].team !== ROLES[s.roles[s.lovers[1]]].team) {
    winners = s.lovers; msg = '💘 Les amoureux sont les derniers survivants : ils gagnent ensemble !';
  }
  else if (a.length === 1 && solos.length === 1) {
    winners = solos; const R = ROLES[s.roles[solos[0]]];
    msg = `${R.icon} ${nameOf(solos[0])}, le ${R.name}, est le dernier survivant : il gagne seul !`;
  }
  else if (w === 0 && !solos.length) { winners = all.filter(i => ROLES[s.roles[i]].team === 'village'); msg = '🎉 Plus aucun loup ni tueur : le village gagne !'; }
  else if (w > 0 && w === a.length) { winners = all.filter(i => isWolf(s, i)); msg = '🐺 Il ne reste que des loups : la meute gagne !'; }
  if (!msg) return false;
  s.phase = 'end'; s.step = null; s.deadline = null; s.seq++;
  s.revealed = s.roles.map(() => true);
  if (winners) { s.winners = winners; s.winner = winners[0]; }
  log(s, msg, 'end');
  return true;
}

// Qui doit encore agir (utilisé par les bots et pour finir une étape dès que tout le monde a joué)
function actors(s) {
  if (s.phase === 'night') {
    if (s.step === 'loups') return alive(s).filter(i => isWolf(s, i) && s.wolfVotes[i] === undefined);
    const h = holder(s, s.step);
    return h === -1 ? [] : [h];
  }
  if (s.phase === 'day') return alive(s).filter(i => !s.skip.includes(i));
  if (s.phase === 'vote') return alive(s).filter(i => s.votes[i] === undefined);
  if (s.phase === 'hunter') return [s.hunter];
  return [];
}

function wolfChoice(s) {
  const tally = {};
  for (const t of Object.values(s.wolfVotes)) if (t !== null) tally[t] = (tally[t] || 0) + 1;
  const ranked = Object.entries(tally).sort((a, b) => b[1] - a[1]);
  if (!ranked.length) return null;
  const best = ranked.filter(r => r[1] === ranked[0][1]);
  return +best[Math.floor(Math.random() * best.length)][0];
}
// Les loups ne peuvent pas dévorer l'Assassin : l'attaque échoue sans bruit
function setWolfVictim(s, t) {
  s.victim = t !== null && s.roles[t] === 'assassin' ? null : t;
}

module.exports = {
  id: 'loupgarou', name: 'Loup-Garou', emoji: '🐺', minPlayers: 5, maxPlayers: 12, anyTurn: true, simultaneous: true,
  tagline: 'Bluff et déduction', ROLES,
  defaultSettings: () => sanitizeSettings(),
  sanitizeSettings,
  // Aperçu de la composition (affiché dans le salon)
  preview: (n, settings) => {
    const counts = {};
    for (const r of composition(Math.max(5, n), settings)) counts[r] = (counts[r] || 0) + 1;
    return counts;
  },
  init(first = 0, n = 5, settings) {
    const st = sanitizeSettings(settings);
    const T = { step: st.durations.step * 1000 * SPEED, day: st.durations.day * 1000 * SPEED, vote: st.durations.vote * 1000 * SPEED, hunter: 20000 * SPEED };
    const roles = shuffle(composition(n, st));
    // Pour les tests uniquement : LG_FORCE0=pyromane donne ce rôle au premier joueur
    const f = process.env.LG_FORCE0, fi = f ? roles.indexOf(f) : -1;
    if (fi > 0) [roles[0], roles[fi]] = [roles[fi], roles[0]];
    const s = {
      n, roles, alive: Array(n).fill(true), revealed: Array(n).fill(false), T,
      phase: 'night', step: null, night: 0, deadline: null, steps: [], turn: -1,
      lovers: null, potions: { life: true, death: true }, victim: null, saved: false, poisoned: null,
      guarded: null, lastGuard: null, stabbed: null, doused: [], lighter: true, ignite: false,
      peek: { open: false, count: 0 }, spotted: false,
      seen: {}, wolfVotes: {}, votes: {}, skip: [], hunter: null, hunterQueue: [], deaths: [], after: 'day',
      log: [], priv: {}, winner: null, winners: null, draw: false, seq: 0,
      // ordre fixe (et non celui de la distribution, qui révélerait qui a quel rôle)
      composition: (() => { const c = {}; composition(n, st).forEach(r => (c[r] = (c[r] || 0) + 1)); return c; })(),
    };
    s.roles.forEach((r, i) => priv(s, i, `Tu es ${ROLES[r].icon} ${ROLES[r].name}. ${ROLES[r].desc}`));
    const wolves = s.roles.map((r, i) => i).filter(i => isWolf(s, i));
    if (wolves.length > 1) wolves.forEach(i => priv(s, i, `🐺 Ta meute : ${wolves.filter(j => j !== i).map(nameOf).join(', ')}.`));
    startNight(s);
    return s;
  },
  actors,

  // Ce que voit chaque joueur (les rôles restent secrets)
  view(s, me) {
    const dead = me === -1 || !s.alive[me] || s.phase === 'end';
    const wolf = me !== -1 && isWolf(s, me);
    const roles = s.roles.map((r, i) => {
      if (i === me || s.revealed[i] || dead) return r;
      if (wolf && isWolf(s, i)) return r;
      if (s.seen[me]?.[i]) return r;
      return null;
    });
    const myRole = me === -1 ? null : s.roles[me];
    const v = {
      n: s.n, phase: s.phase, step: s.step, night: s.night, deadline: s.deadline, serverNow: now(), turn: -1, seq: s.seq,
      alive: s.alive, roles, myRole, log: s.log.slice(-40), priv: me === -1 ? [] : (s.priv[me] || []).slice(-20),
      deaths: s.deaths, hunter: s.hunter, skip: s.skip.length, skipped: s.skip.includes(me),
      votes: s.phase === 'vote' || s.phase === 'end' ? s.votes : {},
      winner: s.winner, winners: s.winners, draw: s.draw, composition: s.composition,
      lover: s.lovers && s.lovers.includes(me) ? s.lovers.find(x => x !== me) : null,
      lovers: dead && s.lovers ? s.lovers : null,
      toAct: actors(s).includes(me),
    };
    if (wolf || dead) v.wolfVotes = s.step === 'loups' ? s.wolfVotes : {};
    if (myRole === 'sorciere' || dead) { v.potions = s.potions; if (s.step === 'sorciere') v.victim = s.victim; }
    if (wolf && s.step === 'loups') v.wolfTarget = wolfChoice({ wolfVotes: s.wolfVotes });
    if (myRole === 'garde' || dead) v.lastGuard = s.lastGuard;
    if (myRole === 'pyromane' || dead) { v.doused = s.doused.filter(i => s.alive[i]); v.lighter = s.lighter; }
    if (myRole === 'petitefille' || dead) { v.peeking = s.peek.open; v.peekRisk = Math.round(PEEK_RISK(s.peek.count) * 100); v.spotted = s.spotted; }
    return v;
  },

  move(s, p, mv) {
    if (s.phase === 'end') return 'La partie est terminée.';
    if (!s.alive[p] && !(s.phase === 'hunter' && s.hunter === p)) return 'Tu es mort… 👻 Tu peux seulement discuter avec les autres fantômes.';
    const t = Number.isInteger(mv.target) ? mv.target : null;
    const valid = i => Number.isInteger(i) && i >= 0 && i < s.n && s.alive[i];

    if (s.phase === 'night') {
      const role = s.roles[p];
      // La Petite Fille entrouvre / referme son rideau pendant le tour des loups
      if (mv.type === 'peek') {
        if (role !== 'petitefille' || s.step !== 'loups') return 'Tu ne peux espionner que pendant le tour des loups.';
        const open = !!mv.open;
        if (open && !s.peek.open) alive(s).filter(i => isWolf(s, i)).forEach(w => priv(s, w, '👀 Un rideau a bougé dans le village… quelqu\u2019un vous espionne !'));
        s.peek.open = open; s.seq++;
        return;
      }
      const mine = s.step === 'loups' ? role === 'loup' : role === s.step;
      if (!mine) return 'Ce n’est pas ton tour, tu dors 😴';
      if (s.step === 'cupidon') {
        const [a, b] = Array.isArray(mv.targets) ? mv.targets : [];
        if (!valid(a) || !valid(b) || a === b) return 'Choisis deux joueurs différents.';
        s.lovers = [a, b];
        priv(s, p, `💘 Tu as uni ${nameOf(a)} et ${nameOf(b)}.`);
        priv(s, a, `💘 Cupidon t'a frappé(e) : tu es amoureux(se) de ${nameOf(b)} ! Si l'un meurt, l'autre aussi.`);
        priv(s, b, `💘 Cupidon t'a frappé(e) : tu es amoureux(se) de ${nameOf(a)} ! Si l'un meurt, l'autre aussi.`);
        nextStep(s); return;
      }
      if (s.step === 'voyante') {
        if (mv.type === 'pass') { nextStep(s); return; }
        if (!valid(t) || t === p) return 'Choisis un autre joueur vivant.';
        (s.seen[p] ||= {})[t] = true;
        const R = ROLES[s.roles[t]];
        priv(s, p, `🔮 Ta boule de cristal révèle : ${nameOf(t)} est ${R.icon} ${R.name}.`);
        nextStep(s); return;
      }
      if (s.step === 'garde') {
        if (!valid(t)) return 'Choisis un joueur vivant.';
        if (t === s.lastGuard) return 'Tu as déjà protégé ce joueur la nuit dernière : choisis quelqu’un d’autre.';
        s.guarded = t; s.lastGuard = t;
        priv(s, p, `🛡️ Cette nuit, tu veilles sur ${nameOf(t)}.`);
        nextStep(s); return;
      }
      if (s.step === 'loups') {
        if (!valid(t) || isWolf(s, t)) return 'Choisis une victime qui n’est pas un loup.';
        s.wolfVotes[p] = t;
        const wolves = alive(s).filter(i => isWolf(s, i));
        if (wolves.every(i => s.wolfVotes[i] === t)) { setWolfVictim(s, t); nextStep(s); }
        return;
      }
      if (s.step === 'assassin') {
        if (mv.type === 'pass') { nextStep(s); return; }
        if (!valid(t) || t === p) return 'Choisis un autre joueur vivant.';
        s.stabbed = t;
        priv(s, p, `🗡️ Tu as choisi ta cible : ${nameOf(t)}.`);
        nextStep(s); return;
      }
      if (s.step === 'pyromane') {
        if (mv.type === 'ignite') {
          if (!s.lighter) return 'Ton briquet a déjà servi !';
          if (!s.doused.some(i => s.alive[i])) return 'Personne n’est arrosé d’huile pour l’instant.';
          s.lighter = false; s.ignite = true;
          priv(s, p, '🔥 Tu allumes ton briquet… les maisons arrosées vont brûler !');
          nextStep(s); return;
        }
        if (mv.type === 'pass') { nextStep(s); return; }
        const targets = [...new Set(Array.isArray(mv.targets) ? mv.targets : [t])].filter(i => valid(i) && i !== p);
        if (!targets.length || targets.length > 2) return 'Choisis 1 ou 2 joueurs à arroser.';
        for (const i of targets) if (!s.doused.includes(i)) s.doused.push(i);
        priv(s, p, `🛢️ Tu as arrosé d'huile ${targets.map(nameOf).join(' et ')}.`);
        nextStep(s); return;
      }
      if (s.step === 'sorciere') {
        if (mv.save && s.potions.life && s.victim !== null) { s.saved = true; s.potions.life = false; priv(s, p, `🧪 Tu as sauvé ${nameOf(s.victim)} avec ta potion de vie.`); }
        if (valid(mv.kill) && mv.kill !== p && s.potions.death) { s.poisoned = mv.kill; s.potions.death = false; priv(s, p, `☠️ Tu as empoisonné ${nameOf(mv.kill)}.`); }
        nextStep(s); return;
      }
      return 'Ce n’est pas ton tour, tu dors 😴';
    }
    if (s.phase === 'day') {
      if (mv.type !== 'skip') return 'Le vote n’a pas encore commencé.';
      if (!s.skip.includes(p)) s.skip.push(p);
      if (s.skip.length > alive(s).length / 2) startVote(s);
      return;
    }
    if (s.phase === 'vote') {
      if (!valid(t) || t === p) return 'Vote pour un autre joueur vivant.';
      s.votes[p] = t;
      if (alive(s).every(i => s.votes[i] !== undefined)) resolveVote(s);
      return;
    }
    if (s.phase === 'hunter') {
      if (p !== s.hunter) return 'Seul le Chasseur peut tirer.';
      if (!valid(t) || t === p) return 'Vise un joueur vivant.';
      kill(s, t, 'chasseur');
      continueAfterDeaths(s);
      return;
    }
  },

  // Chrono écoulé
  timer(s) {
    if (s.phase === 'night') {
      if (s.step === 'loups') { setWolfVictim(s, wolfChoice(s)); if (!Object.keys(s.wolfVotes).length) log(s, '🐾 Les loups n’ont pas réussi à se décider…', 'info'); }
      if (s.step === 'garde') s.lastGuard = null; // pas de protection cette nuit
      nextStep(s);
    } else if (s.phase === 'day') startVote(s);
    else if (s.phase === 'vote') resolveVote(s);
    else if (s.phase === 'hunter') { log(s, `🏹 Le Chasseur n'a pas tiré.`, 'info'); s.hunterQueue = []; s.hunter = null; continueAfterDeaths(s); }
  },

  // Chat : qui peut parler, et qui entend
  chatChannel(s, p) {
    if (p === -1) return 'dead';
    if (s.phase === 'end') return 'all';
    if (!s.alive[p]) return 'dead';
    if (s.phase === 'night') return isWolf(s, p) ? 'wolves' : null;
    return 'all';
  },
  // 'full' : entend tout, 'anon' : entend sans savoir qui parle, false : n'entend pas
  hears(s, q, channel) {
    if (channel === 'all') return 'full';
    const deadOrSpec = q === -1 || !s.alive[q] || s.phase === 'end';
    if (channel === 'dead') return deadOrSpec ? 'full' : false;
    if (channel === 'wolves') {
      if (deadOrSpec || isWolf(s, q)) return 'full';
      if (s.roles[q] === 'petitefille' && s.phase === 'night' && s.step === 'loups' && s.peek.open) return 'anon';
      return false;
    }
    return false;
  },
};
