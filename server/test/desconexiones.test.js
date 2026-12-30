const { describe, it: test } = require('node:test');
const assert = require('node:assert');
const { server, wait } = require('./ayuda');

async function room(port, names, env) {
  const s = await server(port, { env });
  const adminToken = await s.admin();
  const admin = await s.phone(adminToken);
  admin.emit('admin:activate'); await wait(80);
  const people = {};
  for (const n of names) { const p = await s.player(n); people[n] = { ...p, tel: await s.phone(p.token) }; }
  await wait(80);
  return { s, admin, adminToken, people };
}
const start = (tel, pruebas, rounds = 1) => tel.emit('match:start', { pruebas, rounds });

// Cada caso usa su propio servidor, así que pueden ir a la vez.
describe('desconexiones', { concurrency: 5 }, () => {
test('la conexión vieja del admin muere después de volver: no pasa nada', async (t) => {
  const { s, admin, adminToken, people } = await room(4111, ['Ana']); t.after(() => s.stop());
  start(admin, ['vf']); await people.Ana.tel.until('step:show');
  const back = await s.phone(adminToken); await back.until('reconnected');
  admin.disconnect(); await wait(200);
  assert.equal(back.state.active, true); assert.equal(back.state.match.state, 'playing'); assert.equal(back.state.adminOnline, true);
});

test('se va el admin: la partida sigue, otro la avanza y él recupera su pantalla', async (t) => {
  const { s, admin, adminToken, people } = await room(4112, ['Ana', 'Leo']); t.after(() => s.stop());
  const { Ana, Leo } = people;
  start(admin, ['cadena', 'vf'], 2); await Ana.tel.until('step:show');
  Ana.tel.emit('round:next'); // con el admin presente, un jugador no manda
  admin.disconnect(); await wait(150);
  assert.equal(Ana.tel.state.active, true); assert.equal(Ana.tel.state.adminOnline, false);
  assert.equal(Ana.tel.state.match.state, 'playing');
  const r = await Ana.tel.until('round:result', 20000);
  assert.deepEqual(r.standings.map(x => x.name).sort(), ['Ana', 'Leo', 'jefa']);
  assert.equal(r.standings.find(x => x.name === 'jefa').connected, false);
  Ana.tel.emit('round:next'); await Leo.tel.until('step:show', 8000, Leo.tel.got.length);
  const back = await s.phone(adminToken); const d = await back.until('reconnected');
  assert.equal(d.play.prueba, 'vf'); assert.equal(d.step.prueba, 'vf'); assert.ok(d.clockMs > 5000 && d.clockMs <= 15000);
});

test('si el admin no vuelve a tiempo, se cierran partida y puerta', async (t) => {
  const { s, admin, people } = await room(4113, ['Ana'], { ADMIN_AWAY_MS: '600' }); t.after(() => s.stop());
  start(admin, ['vf']); await wait(100); admin.disconnect(); await wait(300);
  assert.equal(people.Ana.tel.state.active, true);
  await people.Ana.tel.until('session:closed'); await wait(50);
  assert.equal(people.Ana.tel.state.active, false); assert.equal(people.Ana.tel.state.match, null);
});

test('no se espera a un desconectado, pero sale en resultados, podio y premios', async (t) => {
  const { s, admin, people } = await room(4114, ['Ana', 'Leo']); t.after(() => s.stop());
  const { Ana, Leo } = people;
  start(admin, ['vf']); await Ana.tel.until('step:show');
  admin.emit('step:answer', true); Ana.tel.emit('step:answer', false); await wait(100);
  assert.equal(admin.last('step:reveal'), undefined);
  Leo.tel.disconnect(); // era el único que faltaba
  const { reveal } = await admin.until('step:reveal', 1500);
  assert.equal(reveal.results.length, 3);
  for (let i = 1; i < 4; i++) { const n = admin.got.length; await admin.until('step:show', 9000, n); admin.emit('step:answer', true); Ana.tel.emit('step:answer', true); }
  const r = await admin.until('round:result', 9000);
  assert.equal(r.podium.length, 3);
  admin.emit('round:next'); const fin = await admin.until('match:finished');
  assert.equal(fin.awards.length, 3); assert.equal(fin.standings.length, 3);
  const back = await s.phone(Leo.token); const d = await back.until('reconnected');
  assert.equal(d.finished.awards.length, 3); // antes se perdían los premios al volver
});

test('¡Basta!: cuenta lo escrito antes de bloquearse el móvil, y el margen funciona', async (t) => {
  const { s, admin, people } = await room(4115, ['Ana']); t.after(() => s.stop());
  const { Ana } = people;
  start(admin, ['basta']); const { content } = await admin.until('round:play');
  const all = Object.fromEntries(content.categories.map(c => [c, `${content.letter}aaa`]));
  Ana.tel.emit('player:draft', { [content.categories[0]]: `${content.letter}bbb` }); await wait(80);
  Ana.tel.disconnect(); await wait(80);
  const back = await s.phone(Ana.token); const d = await back.until('reconnected');
  assert.equal(d.play.answers[content.categories[0]], `${content.letter}bbb`); assert.equal(d.play.submitted, false);
  const t0 = Date.now(); admin.emit('player:basta', all); await back.until('round:basta');
  back.emit('player:draft', { [content.categories[1]]: `${content.letter}ccc` }); // dentro del margen
  back.emit('player:answers', { [content.categories[0]]: 123 }); await wait(50); // dato raro: no rompe
  assert.ok(await s.alive());
  const r = await admin.until('round:result', 12000);
  assert.ok(Date.now() - t0 < 12000);
  assert.ok(r.reveal.details[Ana.user.id]);
});

test('¡Basta!: el borrador de un desconectado puntúa', async (t) => {
  const { s, admin, people } = await room(4116, ['Ana']); t.after(() => s.stop());
  start(admin, ['basta']); const { content } = await admin.until('round:play');
  const [c0] = content.categories;
  people.Ana.tel.emit('player:draft', { [c0]: `${content.letter}bbb` }); await wait(80); people.Ana.tel.disconnect();
  admin.emit('player:basta', Object.fromEntries(content.categories.map(c => [c, `${content.letter}aaa`])));
  const r = await admin.until('round:result', 12000);
  assert.equal(r.reveal.details[people.Ana.user.id][c0].total, 10);
});

test('Salir o saltar mientras la IA prepara la prueba', async (t) => {
  const { s, admin, people } = await room(4117, ['Ana'], { FAKE_API_MS: '1200' }); t.after(() => s.stop());
  start(admin, ['vf']); await wait(3300); admin.emit('match:reset'); await wait(1500);
  assert.equal(people.Ana.tel.last('round:play'), undefined); // la partida terminada no revive
  start(admin, ['vf', 'cadena'], 2); await admin.until('step:show', 9000);
  admin.emit('round:skip'); await wait(3200);
  const back = await s.phone(people.Ana.token); const d = await back.until('reconnected');
  assert.equal(d.play.prueba, 'cadena'); assert.equal(d.step, null); // antes llegaba el paso de vf
  await back.until('step:show'); assert.equal(back.last('step:show').prueba, 'cadena');
  assert.doesNotMatch(s.log(), /❌/);
});

test('pausas: el reloj se conserva y nadie bloquea a los demás al irse', async (t) => {
  const { s, admin, people } = await room(4118, ['Ana', 'Leo']); t.after(() => s.stop());
  const { Ana, Leo } = people;
  start(admin, ['vf']); await wait(100);
  Leo.tel.emit('match:pause_toggle'); await wait(1300);
  assert.deepEqual(Ana.tel.last('round:instr_tick').pausedBy, ['Leo']);
  Leo.tel.disconnect(); await Ana.tel.until('step:show');
  admin.emit('admin:pause_toggle'); const { clockMs } = await Ana.tel.until('round:paused'); await wait(1500);
  admin.disconnect(); await wait(100);
  Ana.tel.emit('admin:pause_toggle'); // sin admin, puede reanudar cualquiera
  const r = await Ana.tel.until('round:resumed'); assert.ok(Math.abs(r.clockMs - clockMs) < 50);
});

test('quien llega tarde espera y entra en la ronda siguiente', async (t) => {
  const s = await server(4119); t.after(() => s.stop());
  const eva = await s.player('Eva'); const tel = await s.phone(eva.token); await wait(80);
  assert.equal(tel.state.players.length, 0); // puerta cerrada: espera fuera
  const admin = await s.phone(await s.admin()); admin.emit('admin:activate'); await wait(100);
  assert.ok(tel.state.players.some(p => p.name === 'Eva')); // y entra sola al abrirse
  start(admin, ['vf', 'cadena'], 2); await admin.until('step:show');
  const leo = await s.player('Leo'); const late = await s.phone(leo.token); await wait(100);
  assert.equal(late.last('step:show'), undefined);
  admin.emit('round:skip'); const i = await late.until('round:instructions');
  assert.equal(i.standings.length, 3);
});
});
