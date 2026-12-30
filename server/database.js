const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');

// DB_PATH apunta al volumen de Railway (p. ej. /data/basta.db). Sin ella, el
// archivo vive junto al código y se pierde en cada despliegue.
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'basta.db');
if (!fs.existsSync(path.dirname(DB_PATH))) {
  console.warn(`⚠️  No existe ${path.dirname(DB_PATH)}: ¿está montado el volumen? La creo, pero los datos se perderán al desplegar.`);
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
}
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
console.log(`💾 Base de datos: ${DB_PATH}`);

db.exec(`
  CREATE TABLE IF NOT EXISTS players (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL COLLATE NOCASE,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    total_points INTEGER DEFAULT 0,
    games_played INTEGER DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS game_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    played_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    game_type TEXT NOT NULL,
    rounds INTEGER,
    player_count INTEGER
  );
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT
  );
`);

function getSetting(key) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : null;
}
function setSetting(key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}

// Memoria anti-repetición: lista de lo ya usado por prueba (para no repetir preguntas).
function getUsed(prueba) {
  try { return JSON.parse(getSetting('used_' + prueba) || '[]'); } catch { return []; }
}
function pushUsed(prueba, items, cap = 80) {
  if (!Array.isArray(items) || !items.length) return;
  const next = [...items.map(String), ...getUsed(prueba)];
  const seen = new Set(); const out = [];
  for (const x of next) {
    const k = x.toLowerCase().trim();
    if (k && !seen.has(k)) { seen.add(k); out.push(x); }
    if (out.length >= cap) break;
  }
  setSetting('used_' + prueba, JSON.stringify(out));
}

function clearAllUsed() {
  db.prepare("DELETE FROM settings WHERE key LIKE 'used_%'").run();
}

module.exports = db;
module.exports.getSetting = getSetting;
module.exports.setSetting = setSetting;
module.exports.getUsed = getUsed;
module.exports.pushUsed = pushUsed;
module.exports.clearAllUsed = clearAllUsed;
