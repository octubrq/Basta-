const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const jwt = require('jsonwebtoken');
const { server, wait, ENV } = require('./ayuda');

test('acceso', async (t) => {
  const s = await server(4101);
  t.after(() => s.stop());

  await t.test('no existe el registro de admin', async () => {
    assert.equal((await s.post('/api/admin/register', { username: 'intruso', password: 'abcd' })).status, 404);
  });
  await t.test('admin y solo entran con las contraseñas de las variables', async () => {
    assert.equal((await s.post('/api/admin/login', { username: 'javier', password: '1234' })).status, 401);
    assert.equal((await s.post('/api/admin/login', { username: 'JEFA', password: ENV.ADMIN_PASSWORD })).user.role, 'admin');
    assert.equal((await s.post('/api/player/solo', { name: 'Ana', password: 'otra' })).status, 401);
    assert.equal((await s.post('/api/player/solo', { name: 'Ana', password: ENV.SOLO_PASSWORD })).user.solo, true);
  });
  await t.test('un token falsificado con el secreto antiguo no entra', async () => {
    const fake = jwt.sign({ id: 'admin_1', name: ENV.ADMIN_USER, role: 'admin' }, 'basta-game-secret-2024');
    await assert.rejects(s.phone(fake), /Invalid token/);
    const noPrint = jwt.sign({ id: 'admin_1', name: ENV.ADMIN_USER, role: 'admin' }, ENV.JWT_SECRET);
    await assert.rejects(s.phone(noPrint), /Invalid token/);
  });
  await t.test('datos raros no tumban el servidor', async () => {
    assert.equal((await s.post('/api/player/join', { name: 7 })).status, 400);
    const a = await s.phone(await s.admin());
    for (const e of ['admin:config', 'admin:set_profile', 'match:start', 'alive']) a.emit(e, null);
    a.emit('match:start', { pruebas: 'basta' });
    await wait(150);
    assert.ok(await s.alive()); a.disconnect();
  });
});

test('tras recrearse la BD, una sesión vieja no entra como otro jugador', async () => {
  const one = await server(4102); const ana = await one.player('Ana'); await one.stop();
  const two = await server(4102); const luis = await two.player('Luis');
  assert.equal(ana.user.id, luis.user.id); // mismo número, distinta persona
  await assert.rejects(two.phone(ana.token), /Invalid token/);
  await two.stop();
});

test('con la misma BD (volumen), la sesión sobrevive a un despliegue', async () => {
  const one = await server(4103); const ana = await one.player('Ana'); await one.stop();
  const two = await server(4103, { dir: one.dir });
  const p = await two.phone(ana.token); assert.ok(p.connected); p.disconnect(); await two.stop();
});

test('si falta una variable, no arranca y dice cuál', () => {
  const r = spawnSync(process.execPath, ['-e', `process.loadEnvFile = () => {}; require(${JSON.stringify(path.join(__dirname, '../env.js'))})`],
    { env: { PATH: process.env.PATH, ...ENV, JWT_SECRET: '' }, encoding: 'utf8' });
  assert.equal(r.status, 1); assert.match(r.stderr, /JWT_SECRET/);
});
