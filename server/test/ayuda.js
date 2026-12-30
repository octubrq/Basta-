const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { io } = require('../../client/node_modules/socket.io-client');

const wait = (ms) => new Promise(r => setTimeout(r, ms));
const ENV = { ADMIN_USER: 'jefa', ADMIN_PASSWORD: 'clave-admin', SOLO_PASSWORD: 'clave-solo', JWT_SECRET: 'secreto-de-prueba', ANTHROPIC_API_KEY: 'falsa' };

// Arranca el servidor real con su propia BD temporal.
async function server(port, extra = {}) {
  const dir = extra.dir || fs.mkdtempSync(path.join(os.tmpdir(), 'basta-'));
  const child = spawn(process.execPath, ['-r', path.join(__dirname, 'api-falsa.js'), path.join(__dirname, '../index.js')], {
    env: { PATH: process.env.PATH, ...ENV, PORT: port, DB_PATH: path.join(dir, 'basta.db'), ...extra.env },
  });
  let log = '';
  child.stdout.on('data', d => { log += d; }); child.stderr.on('data', d => { log += d; });
  const base = `http://localhost:${port}`;
  for (let i = 0; i < 100; i++) { try { await fetch(`${base}/api/status`); break; } catch { await wait(50); } }

  const post = async (p, body) => {
    const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, ...(await r.json()) };
  };
  // Un "móvil": guarda todo lo que recibe y permite esperar un mensaje.
  const phone = (token) => new Promise((resolve, reject) => {
    const s = io(base, { auth: { token }, transports: ['websocket'], forceNew: true, reconnection: false });
    s.got = []; s.state = null;
    s.onAny((ev, d) => { s.got.push([ev, d]); if (ev === 'game:state') s.state = d; });
    s.last = (ev) => [...s.got].reverse().find(([e]) => e === ev)?.[1];
    s.until = async (ev, ms = 8000, from = 0) => {
      for (let t = 0; t < ms; t += 20) { const hit = s.got.slice(from).find(([e]) => e === ev); if (hit) return hit[1]; await wait(20); }
      throw new Error(`No llegó ${ev}`);
    };
    s.on('connect', () => resolve(s)); s.on('connect_error', reject);
  });
  return {
    base, dir, post, phone, log: () => log,
    admin: async () => (await post('/api/admin/login', { username: ENV.ADMIN_USER, password: ENV.ADMIN_PASSWORD })).token,
    player: async (name) => post('/api/player/join', { name }),
    alive: async () => { try { return (await fetch(`${base}/api/status`)).ok; } catch { return false; } },
    stop: () => new Promise(r => { child.on('exit', r); child.kill(); }),
  };
}
module.exports = { server, wait, ENV };
