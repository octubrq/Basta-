const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const env = require('./env');
const db = require('./database');

const ADMIN_ID = 'admin_1';

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
const sameSecret = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));
// Huella de la contraseña dentro del token: si la cambias en Railway, las
// sesiones que se abrieron con la antigua dejan de valer.
const print = (secret) => crypto.createHmac('sha256', env.JWT_SECRET).update(secret).digest('hex').slice(0, 16);
const sign = (data, expiresIn) => jwt.sign(data, env.JWT_SECRET, { expiresIn });

const isText = (v) => typeof v === 'string';

function adminLogin(username, password) {
  if (!isText(username) || !isText(password) || !username || !password) return { error: 'Usuario y contraseña obligatorios' };
  const okUser = username.trim().toLowerCase() === env.ADMIN_USER.toLowerCase();
  if (!sameSecret(password, env.ADMIN_PASSWORD) || !okUser) return { error: 'Credenciales incorrectas' };
  const user = { id: ADMIN_ID, name: env.ADMIN_USER, role: 'admin' };
  return { user, token: sign({ ...user, pw: print(env.ADMIN_PASSWORD) }, '30d') };
}

function getOrCreatePlayer(name) {
  const row = db.prepare('SELECT id, name, total_points FROM players WHERE name = ?').get(name);
  if (row) return row;
  const r = db.prepare('INSERT INTO players (name) VALUES (?)').run(name);
  return { id: r.lastInsertRowid, name, total_points: 0 };
}

function enter(name, extra = {}, claims = {}) {
  if (!isText(name) || name.trim().length < 2) return { error: 'Nombre mínimo 2 caracteres' };
  const row = getOrCreatePlayer(name.trim().slice(0, 20));
  const user = { id: `player_${row.id}`, name: row.name, role: 'player', ...extra };
  return { user: { ...user, total_points: row.total_points }, token: sign({ ...user, ...claims }, '7d') };
}

const playerJoin = (name) => enter(name);

function playerSolo(name, password) {
  if (!isText(password) || !sameSecret(password, env.SOLO_PASSWORD)) return { error: 'Contraseña de solo incorrecta' };
  return enter(name, { solo: true }, { pw: print(env.SOLO_PASSWORD) });
}

function verifyToken(token) {
  try {
    const d = jwt.verify(token, env.JWT_SECRET);
    if (d.role === 'admin') {
      if (d.id !== ADMIN_ID || d.name !== env.ADMIN_USER || d.pw !== print(env.ADMIN_PASSWORD)) return null;
      return { id: ADMIN_ID, name: env.ADMIN_USER, role: 'admin' };
    }
    if (d.solo && d.pw !== print(env.SOLO_PASSWORD)) return null;
    const row = db.prepare('SELECT id, name FROM players WHERE id = ?').get(parseInt(String(d.id).replace('player_', ''), 10));
    // El número no basta: si la BD se recrea, el jugador 3 puede ser otra persona.
    if (!row || row.name !== d.name) return null;
    return { id: `player_${row.id}`, name: row.name, role: 'player', solo: !!d.solo };
  } catch { return null; }
}

module.exports = { adminLogin, playerJoin, playerSolo, verifyToken };
