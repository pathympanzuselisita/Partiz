// Base de données des profils.
// - En ligne : PostgreSQL (Neon) si la variable DATABASE_URL est définie.
// - En local : SQLite intégré à Node, fichier dans DATA_DIR (par défaut ./data).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PG = !!process.env.DATABASE_URL;
let q; // q(sql avec des « ? », paramètres) -> Promise<lignes>

if (PG) {
  const { Pool, types } = require('pg');
  types.setTypeParser(20, v => Number(v)); // BIGINT -> nombre
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 5,
    ssl: /localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL) ? false : { rejectUnauthorized: true },
  });
  pool.on('error', e => console.error('PostgreSQL :', e.message));
  q = async (sql, params = []) => {
    let i = 0;
    return (await pool.query(sql.replace(/\?/g, () => `$${++i}`), params)).rows;
  };
} else {
  const { DatabaseSync } = require('node:sqlite');
  const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const db = new DatabaseSync(path.join(DATA_DIR, 'partiz.db'));
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  q = async (sql, params = []) => db.prepare(sql).all(...params);
}

const SCHEMA = PG ? `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY, name TEXT NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL,
  xp INTEGER NOT NULL DEFAULT 0, wins INTEGER NOT NULL DEFAULT 0, games INTEGER NOT NULL DEFAULT 0,
  avatar BYTEA, avatar_v INTEGER NOT NULL DEFAULT 0, created_at BIGINT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS users_name ON users (lower(name));
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at BIGINT NOT NULL);
CREATE TABLE IF NOT EXISTS game_stats (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, game TEXT NOT NULL,
  played INTEGER NOT NULL DEFAULT 0, wins INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user_id, game));
` : `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL,
  xp INTEGER NOT NULL DEFAULT 0, wins INTEGER NOT NULL DEFAULT 0, games INTEGER NOT NULL DEFAULT 0,
  avatar BLOB, avatar_v INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS users_name ON users (lower(name));
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS game_stats (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, game TEXT NOT NULL,
  played INTEGER NOT NULL DEFAULT 0, wins INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user_id, game));
`;
const ready = (async () => {
  for (const stmt of SCHEMA.split(';').map(s => s.trim()).filter(Boolean)) await q(stmt);
  // Profil PGU (Pathy's Gaming Universe) relié au profil Partiz
  for (const col of ['pgu_id TEXT', 'pgu_av INTEGER NOT NULL DEFAULT 0', 'pgu_friends TEXT']) {
    try { await q(`ALTER TABLE users ADD COLUMN ${PG ? 'IF NOT EXISTS ' : ''}${col}`); }
    catch (e) { if (!/duplicate column/i.test(e.message)) throw e; }
  }
  await q('CREATE UNIQUE INDEX IF NOT EXISTS users_pgu ON users (pgu_id)');
  console.log(`Base de données prête (${PG ? 'PostgreSQL / Neon' : 'SQLite local'})`);
})();
const one = async (sql, params) => (await q(sql, params))[0];

const SESSION_MS = 90 * 24 * 3600 * 1000;
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const hashPass = (pw, salt = crypto.randomBytes(16).toString('hex')) =>
  ({ salt, hash: crypto.scryptSync(pw.normalize('NFKC'), salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex') });

// ---------- Niveaux ----------
// Passer du niveau N au niveau N+1 demande 100 × N XP (1 victoire = 100 XP).
const levelOf = xp => Math.floor((1 + Math.sqrt(1 + (4 * xp) / 50)) / 2);
const xpForLevel = l => 50 * l * (l - 1);
function levelInfo(xp) {
  const level = levelOf(xp), base = xpForLevel(level);
  return { level, xp, into: xp - base, need: xpForLevel(level + 1) - base };
}
const XP = { win: 100, draw: 40, loss: 20 };

// Colonnes utiles sans la photo (lourde)
const COLS = 'id, name, xp, wins, games, avatar_v, created_at';
function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id, name: u.name, wins: u.wins, games: u.games,
    avatar: u.avatar_v > 0 ? `/api/avatar/${u.id}?v=${u.avatar_v}` : null, // négatif : photo retirée
    ...levelInfo(u.xp),
  };
}
const getUser = id => one(`SELECT ${COLS} FROM users WHERE id = ?`, [id]);

async function createSession(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  await q('DELETE FROM sessions WHERE expires_at < ?', [Date.now()]);
  await q('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', [sha(token), userId, Date.now() + SESSION_MS]);
  return token;
}

function checkName(name) {
  const n = String(name ?? '').trim().replace(/\s+/g, ' ');
  if (n.length < 3 || n.length > 16) throw new HttpError(400, 'Le pseudo doit faire entre 3 et 16 caractères.');
  if (!/^[\p{L}\p{N} _.\-]+$/u.test(n)) throw new HttpError(400, 'Le pseudo ne peut contenir que des lettres, chiffres, espaces, « _ », « . » et « - ».');
  return n;
}
function checkPass(pw) {
  if (typeof pw !== 'string' || pw.length < 6 || pw.length > 100) throw new HttpError(400, 'Le mot de passe doit faire au moins 6 caractères.');
  return pw;
}

async function register(name, password) {
  await ready;
  const n = checkName(name); checkPass(password);
  if (await one('SELECT 1 AS x FROM users WHERE lower(name) = lower(?)', [n])) throw new HttpError(409, 'Ce pseudo est déjà pris.');
  const { salt, hash } = hashPass(password);
  let row;
  try {
    row = await one('INSERT INTO users (name, salt, hash, created_at) VALUES (?, ?, ?, ?) RETURNING id', [n, salt, hash, Date.now()]);
  } catch (e) {
    if (/unique/i.test(e.message)) throw new HttpError(409, 'Ce pseudo est déjà pris.');
    throw e;
  }
  return { token: await createSession(row.id), user: publicUser(await getUser(row.id)) };
}

async function login(name, password) {
  await ready;
  const u = await one('SELECT * FROM users WHERE lower(name) = lower(?)', [String(name ?? '').trim()]);
  const ok = u && typeof password === 'string' &&
    crypto.timingSafeEqual(Buffer.from(hashPass(password, u.salt).hash, 'hex'), Buffer.from(u.hash, 'hex'));
  if (!ok) throw new HttpError(401, 'Pseudo ou mot de passe incorrect.');
  return { token: await createSession(u.id), user: publicUser(u) };
}

async function userFromToken(token) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
  await ready;
  const s = await one('SELECT user_id, expires_at FROM sessions WHERE token_hash = ?', [sha(token)]);
  if (!s || s.expires_at < Date.now()) return null;
  return (await getUser(s.user_id)) || null;
}
// Connexion avec un badge PGU vérifié (voir pgu.js) : le profil Partiz est créé au premier passage.
async function pguLogin(c, fetchAvatar) {
  await ready;
  let u = await one('SELECT id, name, pgu_av FROM users WHERE pgu_id = ?', [c.sub]);
  if (!u) {
    const base = checkName(c.name);
    let name = base, i = 1;
    while (await one('SELECT 1 AS x FROM users WHERE lower(name) = lower(?)', [name])) {
      const n = String(++i); name = base.slice(0, 16 - n.length) + n; // pseudo déjà pris ici : Pathy -> Pathy2
    }
    const { salt, hash } = hashPass(crypto.randomBytes(24).toString('hex')); // pas de mot de passe Partiz
    const row = await one('INSERT INTO users (name, salt, hash, created_at, pgu_id) VALUES (?, ?, ?, ?, ?) RETURNING id', [name, salt, hash, Date.now(), c.sub]);
    u = { id: row.id, pgu_av: 0 };
  } else if (u.name !== c.name && /^[\p{L}\p{N} _.\-]{3,16}$/u.test(c.name)) {
    // Pseudo changé sur PGU : repris ici (avec un chiffre s'il est déjà pris par quelqu'un d'autre)
    let name = c.name, i = 1;
    while (await one('SELECT 1 AS x FROM users WHERE lower(name) = lower(?) AND id <> ?', [name, u.id])) {
      const n = String(++i); name = c.name.slice(0, 16 - n.length) + n;
    }
    if (name !== u.name) await q('UPDATE users SET name = ? WHERE id = ?', [name, u.id]);
  }
  // Photo du profil PGU, recopiée quand elle change
  if (c.av && c.av !== u.pgu_av && fetchAvatar) {
    try {
      const buf = await fetchAvatar(c.avatar);
      if (buf) await q('UPDATE users SET avatar = ?, avatar_v = ABS(avatar_v) + 1, pgu_av = ? WHERE id = ?', [buf, c.av, u.id]);
    } catch (e) { console.error('Photo PGU :', e.message); }
  }
  else if (!c.av && u.pgu_av) await q('UPDATE users SET avatar = NULL, avatar_v = -(ABS(avatar_v) + 1), pgu_av = 0 WHERE id = ?', [u.id]); // photo retirée sur PGU
  // Amis PGU (identifiants), gardés pour le panneau « Amis PGU »
  if (Array.isArray(c.friends)) await q('UPDATE users SET pgu_friends = ? WHERE id = ?', [JSON.stringify(c.friends.filter(x => typeof x === 'string' && x.length <= 64).slice(0, 300)), u.id]);
  return { token: await createSession(u.id), user: publicUser(await getUser(u.id)) };
}

// Amis PGU qui ont déjà un profil Partiz (+ nombre de ceux qui ne sont pas encore venus)
async function pguFriends(userId) {
  const r = await one('SELECT pgu_friends FROM users WHERE id = ?', [userId]);
  let ids = []; try { ids = JSON.parse(r?.pgu_friends || '[]'); } catch {}
  if (!ids.length) return { friends: [], missing: 0 };
  const rows = await q(`SELECT ${COLS} FROM users WHERE pgu_id IN (${ids.map(() => '?').join(',')})`, ids);
  return { friends: rows.map(publicUser).sort((a, b) => a.name.localeCompare(b.name, 'fr')), missing: ids.length - rows.length };
}

// Suppression définitive du profil (sessions, statistiques et photo partent avec, en cascade)
async function deleteUser(userId, confirm) {
  const u = await getUser(userId);
  if (!u) throw new HttpError(404, 'Profil introuvable.');
  if (String(confirm ?? '').trim().toLowerCase() !== u.name.toLowerCase()) throw new HttpError(403, 'Tape ton pseudo exactement pour confirmer.');
  await q('DELETE FROM sessions WHERE user_id = ?', [userId]);
  await q('DELETE FROM game_stats WHERE user_id = ?', [userId]);
  await q('DELETE FROM users WHERE id = ?', [userId]);
}

const logout = token => q('DELETE FROM sessions WHERE token_hash = ?', [sha(String(token))]);

// Photo : JPEG / PNG / WebP envoyée en data URL, déjà réduite par le navigateur (max 200 Ko)
async function setAvatar(userId, dataUrl) {
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl ?? ''));
  if (!m) throw new HttpError(400, 'Image invalide.');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 200 * 1024) throw new HttpError(413, 'Image trop lourde.');
  const magic = { jpeg: [0xff, 0xd8], png: [0x89, 0x50], webp: [0x52, 0x49] }[m[1]];
  if (buf[0] !== magic[0] || buf[1] !== magic[1]) throw new HttpError(400, 'Image invalide.');
  await q('UPDATE users SET avatar = ?, avatar_v = ABS(avatar_v) + 1 WHERE id = ?', [buf, userId]);
  return publicUser(await getUser(userId));
}
async function getAvatar(userId) {
  const r = await one('SELECT avatar FROM users WHERE id = ?', [userId]);
  if (!r || !r.avatar) return null;
  const b = Buffer.from(r.avatar);
  return { buf: b, type: b[0] === 0xff ? 'image/jpeg' : b[0] === 0x89 ? 'image/png' : 'image/webp' };
}

// Fin de partie : résultat 'win' | 'draw' | 'loss'
async function recordResult(userId, game, result, factor = 1) {
  const before = await getUser(userId);
  if (!before) return null;
  const gain = Math.round(XP[result] * factor), w = result === 'win' ? 1 : 0;
  await q('UPDATE users SET xp = xp + ?, games = games + 1, wins = wins + ? WHERE id = ?', [gain, w, userId]);
  await q(`INSERT INTO game_stats (user_id, game, played, wins) VALUES (?, ?, 1, ?)
    ON CONFLICT (user_id, game) DO UPDATE SET played = game_stats.played + 1, wins = game_stats.wins + excluded.wins`, [userId, game, w]);
  const after = publicUser(await getUser(userId));
  return { gain, user: after, levelUp: after.level > levelOf(before.xp) };
}

async function profile(name) {
  const u = await one(`SELECT ${COLS} FROM users WHERE lower(name) = lower(?)`, [String(name ?? '')]);
  if (!u) throw new HttpError(404, 'Joueur introuvable.');
  const stats = await q('SELECT game, played, wins FROM game_stats WHERE user_id = ? ORDER BY played DESC', [u.id]);
  const rank = Number((await one('SELECT COUNT(*) AS n FROM users WHERE xp > ?', [u.xp])).n) + 1;
  return { ...publicUser(u), stats, rank, since: u.created_at };
}

const leaderboard = async () => (await q(`SELECT ${COLS} FROM users ORDER BY xp DESC, wins DESC, id LIMIT 10`)).map(publicUser);

module.exports = { HttpError, ready, register, login, pguLogin, pguFriends, deleteUser, logout, userFromToken, publicUser, setAvatar, getAvatar, recordResult, profile, leaderboard, levelInfo, PG };
