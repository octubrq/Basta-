// Carga server/.env en local. En Railway no existe el archivo y se usan las
// variables del panel. Sin valores por defecto: el repo es público, así que si
// falta alguna el servidor no arranca y dice cuál.
const path = require('path');
try { process.loadEnvFile(path.join(__dirname, '.env')); } catch { /* sin archivo */ }

const REQUIRED = ['ADMIN_USER', 'ADMIN_PASSWORD', 'SOLO_PASSWORD', 'JWT_SECRET'];
const missing = REQUIRED.filter(k => !(process.env[k] || '').trim());
if (missing.length) {
  console.error(`\n❌ Faltan variables de entorno: ${missing.join(', ')}`);
  console.error('   En Railway: servicio → Variables. En local: server/.env (mira .env.example).\n');
  process.exit(1);
}

module.exports = Object.fromEntries(REQUIRED.map(k => [k, process.env[k].trim()]));
