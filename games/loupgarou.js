// Loup-Garou — de 5 à 12 joueurs (rôles repris des « Loups de Brumeval »).
// La nuit se joue rôle par rôle, chacun avec un chrono : Cupidon (1re nuit), Voyante, Loups, Sorcière.
// Le jour : débat, puis vote du village. Le serveur appelle timer() quand le chrono d'une étape est écoulé.
const { shuffle } = require('./cards');

const ROLES = {
  loup: { name: 'Loup-Garou', icon: '🐺', team: 'loups', desc: 'Chaque nuit, la meute choisit une victime. Le jour, fais-toi passer pour un villageois !' },
  villageois: { name: 'Villageois', icon: '🧑‍🌾', team: 'village', desc: 'Aucun pouvoir, mais ta voix compte : débats, démasque les loups et vote pour les éliminer.' },
  voyante: { name: 'Voyante', icon: '🔮', team: 'village', desc: 'Chaque nuit, découvre le vrai rôle d’un joueur.' },
  sorciere: { name: 'Sorcière', icon: '🧪', team: 'village', desc: 'Une potion de vie pour sauver la victime des loups, une potion de mort pour éliminer quelqu’un. Chacune ne sert qu’une fois.' },
  chasseur: { name: 'Chasseur', icon: '🏹', team: 'village', desc: 'Si tu meurs, tu tires une dernière balle et emportes quelqu’un avec toi.' },
  cupidon: { name: 'Cupidon', icon: '💘', team: 'village', desc: 'La première nuit, désigne deux amoureux. Si l’un meurt, l’autre meurt de chagrin. S’ils sont les deux derniers, ils gagnent ensemble.' },
  petitefille: { name: 'Petite Fille', icon: '👧', team: 'village', desc: 'La nuit, tu espionnes la meute : tu lis ce que les loups se disent… sans savoir qui parle.' },
};
const SPECIAL = ['voyante', 'sorciere', 'chasseur', 'cupidon', 'petitefille'];
// Durées (ms). LG_SPEED (ex. 0.2) accélère les parties pour les tests.
const SPEED = Math.max(0.05, Math.min(1, +process.env.LG_SPEED || 1));
const T = Object.fromEntries(Object.entries({ step: 25000, day: 75000, vote: 40000, hunter: 20000 }).map(([k, v]) => [k, v * SPEED]));
const now = () => Date.now();

function buildRoles(n) {
  const wolves = Math.max(1, Math.min(n - 1, Math.floor(n / 4)));
  const list = Array(wolves).fill('loup');
  for (const r of SPECIAL) if (list.length < n) list.push(r);
  while (list.length < n) list.push('villageois');
  return shuffle(list);
}

const isWolf = (s, i) => s.roles[i] === 'loup';
const alive = s => s.roles.map((_, i) => i).filter(i => s.alive[i]);
const holder = (s, role) => s.roles.findIndex((r, i) => r === role && s.alive[i]);
const log = (s, txt, kind = 'info') => { s.log.push({ txt, kind, at: now() }); if (s.log.length > 60) s.log.shift(); };
const priv = (s, p, txt) => { (s.priv[p] ||= []).push({ txt, at: now() }); };
const nameOf = i => `{${i}}`; // remplacé par le pseudo côté serveur / client

// ---------- Déroulement ----------
function nightSteps(s) {
  const steps = [];
  if (s.night === 1 && holder(s, 'cupidon') !== -1) steps.push('cupidon');
  if (holder(s, 'voyante') !== -1) steps.push('voyante');
  steps.push('loups');
  if (holder(s, 'sorciere') !== -1 && (s.potions.life || s.potions.death)) steps.push('sorciere');
  return steps;
}
function startNight(s) {
  s.phase = 'night'; s.night++; s.victim = null; s.saved = false; s.poisoned = null;
  s.steps = nightSteps(s);
  log(s, `🌙 La nuit ${s.night} tombe sur le village. Tout le monde s'endort…`, 'phase');
  goStep(s, s.steps[0]);
}
function goStep(s, step) {
  s.step = step; s.deadline = now() + T.step; s.wolfVotes = {}; s.seq++;
}
function nextStep(s) {
  const i = s.steps.indexOf(s.step);
  if (i + 1 < s.steps.length) goStep(s, s.steps[i + 1]);
  else dawn(s);
}
function kill(s, i, cause) {
  if (!s.alive[i]) return;
  s.alive[i] = false; s.revealed[i] = true;
  s.deaths.push({ p: i, cause, role: s.roles[i] });
  const R = ROLES[s.roles[i]];
  const how = { loups: 'a été dévoré(e) par les loups 🐺', poison: 'a été empoisonné(e) 🧪', vote: 'a été éliminé(e) par le village ⚖️', chasseur: 'a été abattu(e) par le Chasseur 🏹', chagrin: 'meurt de chagrin 💔' }[cause];
  log(s, `💀 ${nameOf(i)} ${how}. C'était ${R.icon} ${R.name}.`, 'death');
  if (s.roles[i] === 'chasseur') s.hunterQueue.push(i);
  if (s.lovers && s.lovers.includes(i)) {
    const other = s.lovers.find(x => x !== i);
    if (s.alive[other]) kill(s, other, 'chagrin');
  }
}
function dawn(s) {
  s.deaths = [];
  s.step = null;
  if (s.victim !== null && !s.saved) kill(s, s.victim, 'loups');
  if (s.poisoned !== null) kill(s, s.poisoned, 'poison');
  if (!s.deaths.length) log(s, '☀️ Le jour se lève… et miracle, personne n’est mort cette nuit !', 'phase');
  else log(s, '☀️ Le jour se lève sur le village…', 'phase');
  s.after = 'day';
  continueAfterDeaths(s);
}
function continueAfterDeaths(s) {
  if (checkWin(s)) return;
  const h = s.hunterQueue.shift();
  if (h !== undefined) {
    s.phase = 'hunter'; s.hunter = h; s.deadline = now() + T.hunter; s.seq++;
    log(s, `🏹 ${nameOf(h)} était le Chasseur : il tire une dernière balle !`, 'phase');
    return;
  }
  s.hunter = null;
  if (s.after === 'day') startDay(s); else startNight(s);
}
function startDay(s) {
  s.phase = 'day'; s.deadline = now() + T.day; s.skip = []; s.seq++;
  log(s, `💬 Jour ${s.night} : débattez ! Qui sont les loups ?`, 'phase');
}
function startVote(s) {
  s.phase = 'vote'; s.deadline = now() + T.vote; s.votes = {}; s.seq++;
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
  const a = alive(s), w = a.filter(i => isWolf(s, i)).length;
  const all = s.roles.map((_, i) => i);
  let winners = null, msg = null;
  if (!a.length) { s.draw = true; msg = '🪦 Tout le monde est mort… personne ne gagne.'; }
  else if (s.lovers && a.length === 2 && s.lovers.every(i => s.alive[i]) && isWolf(s, s.lovers[0]) !== isWolf(s, s.lovers[1])) { winners = s.lovers; msg = '💘 Les amoureux sont les derniers survivants : ils gagnent ensemble !'; }
  else if (w === 0) { winners = all.filter(i => !isWolf(s, i)); msg = '🎉 Tous les loups sont morts : le village gagne !'; }
  else if (w === a.length) { winners = all.filter(i => isWolf(s, i)); msg = '🐺 Il ne reste que des loups : la meute gagne !'; }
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
    const h = holder(s, { cupidon: 'cupidon', voyante: 'voyante', sorciere: 'sorciere' }[s.step]);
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

module.exports = {
  id: 'loupgarou', name: 'Loup-Garou', emoji: '🐺', minPlayers: 5, maxPlayers: 12, anyTurn: true, simultaneous: true,
  tagline: 'Bluff et déduction', ROLES,
  init(first = 0, n = 5) {
    const s = {
      n, roles: buildRoles(n), alive: Array(n).fill(true), revealed: Array(n).fill(false),
      phase: 'night', step: null, night: 0, deadline: null, steps: [], turn: -1,
      lovers: null, potions: { life: true, death: true }, victim: null, saved: false, poisoned: null,
      seen: {}, wolfVotes: {}, votes: {}, skip: [], hunter: null, hunterQueue: [], deaths: [], after: 'day',
      log: [], priv: {}, winner: null, winners: null, draw: false, seq: 0,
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
      winner: s.winner, winners: s.winners, draw: s.draw,
      lover: s.lovers && s.lovers.includes(me) ? s.lovers.find(x => x !== me) : null,
      lovers: dead && s.lovers ? s.lovers : null,
      toAct: actors(s).includes(me),
    };
    if (wolf || dead) { v.wolfVotes = s.step === 'loups' ? s.wolfVotes : {}; }
    if (myRole === 'sorciere' || dead) { v.potions = s.potions; if (s.step === 'sorciere') v.victim = s.victim; }
    if (wolf && s.step === 'loups') v.wolfTarget = wolfChoice({ wolfVotes: s.wolfVotes });
    return v;
  },

  move(s, p, mv) {
    if (s.phase === 'end') return 'La partie est terminée.';
    if (!s.alive[p] && !(s.phase === 'hunter' && s.hunter === p)) return 'Tu es mort… 👻 Tu peux seulement discuter avec les autres fantômes.';
    const t = Number.isInteger(mv.target) ? mv.target : null;
    const valid = i => i !== null && i >= 0 && i < s.n && s.alive[i];

    if (s.phase === 'night') {
      const role = s.roles[p];
      if (s.step === 'cupidon') {
        if (role !== 'cupidon') return 'Ce n’est pas ton tour, tu dors 😴';
        const [a, b] = Array.isArray(mv.targets) ? mv.targets : [];
        if (!valid(a) || !valid(b) || a === b) return 'Choisis deux joueurs différents.';
        s.lovers = [a, b];
        priv(s, p, `💘 Tu as uni ${nameOf(a)} et ${nameOf(b)}.`);
        priv(s, a, `💘 Cupidon t'a frappé(e) : tu es amoureux(se) de ${nameOf(b)} ! Si l'un meurt, l'autre aussi.`);
        priv(s, b, `💘 Cupidon t'a frappé(e) : tu es amoureux(se) de ${nameOf(a)} ! Si l'un meurt, l'autre aussi.`);
        nextStep(s); return;
      }
      if (s.step === 'voyante') {
        if (role !== 'voyante') return 'Ce n’est pas ton tour, tu dors 😴';
        if (mv.type === 'pass') { nextStep(s); return; }
        if (!valid(t) || t === p) return 'Choisis un autre joueur vivant.';
        (s.seen[p] ||= {})[t] = true;
        const R = ROLES[s.roles[t]];
        priv(s, p, `🔮 Ta boule de cristal révèle : ${nameOf(t)} est ${R.icon} ${R.name}.`);
        nextStep(s); return;
      }
      if (s.step === 'loups') {
        if (role !== 'loup') return 'Ce n’est pas ton tour, tu dors 😴';
        if (!valid(t) || isWolf(s, t)) return 'Choisis une victime qui n’est pas un loup.';
        s.wolfVotes[p] = t;
        const wolves = alive(s).filter(i => isWolf(s, i));
        if (wolves.every(i => s.wolfVotes[i] === t)) { s.victim = t; nextStep(s); }
        return;
      }
      if (s.step === 'sorciere') {
        if (role !== 'sorciere') return 'Ce n’est pas ton tour, tu dors 😴';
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
      if (s.step === 'loups') { s.victim = wolfChoice(s); if (s.victim === null) log(s, '🐾 Les loups n’ont pas réussi à se décider…', 'info'); }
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
      if (s.roles[q] === 'petitefille' && s.phase === 'night') return 'anon';
      return false;
    }
    return false;
  },
};
