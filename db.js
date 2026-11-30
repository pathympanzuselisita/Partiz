// Base de données des profils (SQLite intégré à Node, comme Sniper Arena).
// Les fichiers sont dans DATA_DIR (par défaut ./data) : sur Render, un disque permanent monté sur /data.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'partiz.db'));
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  salt TEXT NOT NULL, hash TEXT NOT NULL,
  xp INTEGER NOT NULL DEFAULT 0,
  wins INTEGER NOT NULL DEFAULT 0, games INTEGER NOT NULL DEFAULT 0,
  avatar BLOB, avatar_v INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS game_stats (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game TEXT NOT NULL, played INTEGER NOT NULL DEFAULT 0, wins INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, game)
);
`);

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

function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id, name: u.name, wins: u.wins, games: u.games,
    avatar: u.avatar_v ? `/api/avatar/${u.id}?v=${u.avatar_v}` : null,
    ...levelInfo(u.xp),
  };
}
const getUser = id => db.prepare('SELECT * FROM users WHERE id = ?').get(id);

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(sha(token), userId, Date.now() + SESSION_MS);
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

function register(name, password) {
  const n = checkName(name); checkPass(password);
  if (db.prepare('SELECT 1 FROM users WHERE name = ?').get(n)) throw new HttpError(409, 'Ce pseudo est déjà pris.');
  const { salt, hash } = hashPass(password);
  const { lastInsertRowid: id } = db.prepare('INSERT INTO users (name, salt, hash, created_at) VALUES (?, ?, ?, ?)').run(n, salt, hash, Date.now());
  return { token: createSession(Number(id)), user: publicUser(getUser(id)) };
}

function login(name, password) {
  const u = db.prepare('SELECT * FROM users WHERE name = ?').get(String(name ?? '').trim());
  const ok = u && typeof password === 'string' &&
    crypto.timingSafeEqual(Buffer.from(hashPass(password, u.salt).hash, 'hex'), Buffer.from(u.hash, 'hex'));
  if (!ok) throw new HttpError(401, 'Pseudo ou mot de passe incorrect.');
  return { token: createSession(u.id), user: publicUser(u) };
}

function userFromToken(token) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
  const s = db.prepare('SELECT user_id, expires_at FROM sessions WHERE token_hash = ?').get(sha(token));
  if (!s || s.expires_at < Date.now()) return null;
  return getUser(s.user_id) || null;
}
const logout = token => db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha(String(token)));

// Photo : JPEG ou PNG envoyée en data URL, déjà réduite par le navigateur (max 200 Ko)
function setAvatar(userId, dataUrl) {
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl ?? ''));
  if (!m) throw new HttpError(400, 'Image invalide.');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 200 * 1024) throw new HttpError(413, 'Image trop lourde.');
  const magic = { jpeg: [0xff, 0xd8], png: [0x89, 0x50], webp: [0x52, 0x49] }[m[1]];
  if (buf[0] !== magic[0] || buf[1] !== magic[1]) throw new HttpError(400, 'Image invalide.');
  db.prepare('UPDATE users SET avatar = ?, avatar_v = avatar_v + 1 WHERE id = ?').run(buf, userId);
  return publicUser(getUser(userId));
}
function getAvatar(userId) {
  const r = db.prepare('SELECT avatar FROM users WHERE id = ?').get(userId);
  if (!r || !r.avatar) return null;
  const b = Buffer.from(r.avatar);
  const type = b[0] === 0xff ? 'image/jpeg' : b[0] === 0x89 ? 'image/png' : 'image/webp';
  return { buf: b, type };
}

// Fin de partie : résultat 'win' | 'draw' | 'loss'. Renvoie l'ancien et le nouveau niveau.
function recordResult(userId, game, result) {
  const before = getUser(userId);
  if (!before) return null;
  const gain = XP[result];
  db.prepare('UPDATE users SET xp = xp + ?, games = games + 1, wins = wins + ? WHERE id = ?').run(gain, result === 'win' ? 1 : 0, userId);
  db.prepare(`INSERT INTO game_stats (user_id, game, played, wins) VALUES (?, ?, 1, ?)
    ON CONFLICT(user_id, game) DO UPDATE SET played = played + 1, wins = wins + excluded.wins`).run(userId, game, result === 'win' ? 1 : 0);
  const after = publicUser(getUser(userId));
  return { gain, user: after, levelUp: after.level > levelOf(before.xp) };
}

function profile(name) {
  const u = db.prepare('SELECT * FROM users WHERE name = ?').get(String(name ?? ''));
  if (!u) throw new HttpError(404, 'Joueur introuvable.');
  const stats = db.prepare('SELECT game, played, wins FROM game_stats WHERE user_id = ? ORDER BY played DESC').all(u.id);
  const rank = db.prepare('SELECT COUNT(*) AS n FROM users WHERE xp > ?').get(u.xp).n + 1;
  return { ...publicUser(u), stats, rank, since: u.created_at };
}

const leaderboard = () => db.prepare('SELECT * FROM users ORDER BY xp DESC, wins DESC, id LIMIT 10').all().map(publicUser);

module.exports = { HttpError, register, login, logout, userFromToken, publicUser, setAvatar, getAvatar, recordResult, profile, leaderboard, levelInfo, DATA_DIR };
