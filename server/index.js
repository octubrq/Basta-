require('./env'); // lo primero: comprueba que están las variables de entorno
const path = require('path');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const auth = require('./auth');
const db = require('./database');
const G = require('./rooms');
const engine = require('./engine');

const app = express();
const server = http.createServer(app);
const PORT = process.env.PORT || 3001;
// Si el admin se va y no vuelve en este tiempo, se cierran la partida y la puerta.
const ADMIN_AWAY_MS = Number(process.env.ADMIN_AWAY_MS) || 4 * 60 * 60 * 1000;

process.on('unhandledRejection', (e) => console.error('❌ Promesa sin capturar:', e));

app.use(cors()); app.use(express.json());
app.use(express.static(path.join(__dirname, '../client/build')));

const reply = (res, r, failCode) => (r.error ? res.status(failCode).json(r) : res.json(r));
app.post('/api/admin/login', (req, res) => reply(res, auth.adminLogin(req.body.username, req.body.password), 401));
app.post('/api/player/join', (req, res) => reply(res, auth.playerJoin(req.body.name), 400));
app.post('/api/player/solo', (req, res) => reply(res, auth.playerSolo(req.body.name, req.body.password), 401));
app.get('/api/status', (req, res) => res.json({ active: G.game.active }));
app.all('/api/*', (req, res) => res.status(404).json({ error: 'No existe' }));
app.get('*', (req, res) => { res.sendFile(path.join(__dirname, '../client/build/index.html')); });

// Desconectarse ya no rompe nada, así que conviene enterarse pronto (unos 30 s)
// para saber a quién no hay que esperar.
const io = new Server(server, { cors: { origin: '*' }, pingTimeout: 20000, pingInterval: 10000 });
engine.attach(io);

io.use((socket, next) => {
  const token = socket.handshake.auth.token;
  if (!token) return next(new Error('No token'));
  const user = auth.verifyToken(token);
  if (!user) return next(new Error('Invalid token'));
  socket.user = user;
  next();
});

function emitState() { io.emit('game:state', G.getState()); }

// ===== Presencia =====
// Un jugador puede tener dos conexiones a la vez: la nueva y la que murió al
// bloquear el móvil, que el servidor aún no ha dado por perdida. Está conectado
// mientras le quede alguna.
const hasSocket = (id) => (io.sockets.adapter.rooms.get(`p:${id}`)?.size || 0) > 0;

// Mete en la sala a quien tenga permiso. Si la puerta está cerrada, se queda
// esperando y entra solo cuando se abra.
function admit(socket) {
  const u = socket.user;
  const known = G.game.players.has(u.id);
  if (!known && !G.game.active && u.role !== 'admin' && !u.solo) return false;
  G.addPlayer(u);
  if (known) socket.emit('reconnected', { state: G.getState(), ...engine.reconnectData(u.id) });
  else io.emit('player:joined', { name: u.name });
  return true;
}

let awayTimer = null;
function watchAdmin() {
  if (G.adminOnline()) { clearTimeout(awayTimer); awayTimer = null; return; }
  if (awayTimer) return;
  awayTimer = setTimeout(() => {
    awayTimer = null;
    if (G.adminOnline()) return;
    const m = G.game.match;
    if (!G.game.active && m?.mode !== 'multi') return;
    console.log('🌙 El admin no ha vuelto: se cierra la sala');
    if (m?.mode === 'multi') engine.resetMatch();
    G.game.active = false;
    io.emit('session:closed', { message: 'La sala se ha cerrado porque el admin no ha vuelto' });
    emitState();
  }, ADMIN_AWAY_MS);
}

io.on('connection', (socket) => {
  const u = socket.user;
  const isAdmin = u.role === 'admin';
  socket.join(`p:${u.id}`);
  console.log(`🔌 ${u.name} (${u.id}${u.solo ? '/solo' : ''}) conectado`);

  // Ningún mensaje raro de un móvil puede tumbar el servidor.
  const on = (event, fn) => socket.on(event, (...args) => {
    try { fn(...args); } catch (e) { console.error(`❌ Error en ${event}:`, e); }
  });
  const onAdmin = (event, fn) => on(event, (...args) => { if (isAdmin) fn(...args); });

  admit(socket);
  engine.presenceChanged();
  watchAdmin();
  emitState();

  // El móvil comprueba al desbloquearse si su conexión sigue viva.
  on('alive', (ack) => { if (typeof ack === 'function') ack(); });

  // ===== Admin: puerta y config =====
  onAdmin('admin:activate', () => {
    G.game.active = true;
    for (const s of io.sockets.sockets.values()) if (!G.game.players.has(s.user.id)) admit(s);
    emitState();
  });
  onAdmin('admin:deactivate', () => { G.game.active = false; emitState(); });

  onAdmin('admin:config', (cfg) => {
    if (!cfg) return;
    const c = G.game.config;
    if (cfg.categoriesPerRound) c.categoriesPerRound = Math.min(10, Math.max(4, cfg.categoriesPerRound));
    if (cfg.mode) c.mode = cfg.mode;
    if (cfg.endMode) c.endMode = cfg.endMode;
    if (cfg.scrambleMinutes) c.scrambleMinutes = Math.min(10, Math.max(1, cfg.scrambleMinutes));
    if (cfg.scrambleDifficulty) c.scrambleDifficulty = cfg.scrambleDifficulty;
    if (cfg.pistasDifficulty) c.pistasDifficulty = cfg.pistasDifficulty;
    if (cfg.cadenaLetters) c.cadenaLetters = Math.min(2, Math.max(1, cfg.cadenaLetters));
    if (cfg.handicapPercent !== undefined) c.handicapPercent = Math.min(100, Math.max(0, cfg.handicapPercent));
    if (cfg.handicapSeconds !== undefined) c.handicapSeconds = Math.min(15, Math.max(0, cfg.handicapSeconds));
    if (cfg.avoidRepeats !== undefined) c.avoidRepeats = !!cfg.avoidRepeats;
    emitState();
  });
  onAdmin('admin:reset_used', () => {
    db.clearAllUsed();
    socket.emit('info:message', '🧹 Historial de preguntas borrado');
  });
  onAdmin('admin:set_profile', ({ playerId, profile }) => {
    if (!['nino', 'normal', 'mayor'].includes(profile)) return;
    const p = G.game.players.get(String(playerId));
    if (p) { p.profile = profile; emitState(); }
  });

  // ===== Partida =====
  on('match:start', (cfg) => {
    cfg = cfg || {};
    let mode;
    if (isAdmin) mode = cfg.solo ? 'solo' : 'multi';
    else if (u.solo) mode = 'solo';
    else return socket.emit('error:message', 'No estás autorizado a iniciar partida');
    if (mode === 'multi' && !G.game.active) return socket.emit('error:message', 'Abre la puerta primero');

    const r = engine.startMatch(cfg, mode, u.id);
    if (r.error) return socket.emit('error:message', r.error);
    console.log(`🎮 Partida ${mode} iniciada por ${u.name}`);
    emitState();
  });

  const isSoloOwner = () => G.game.match?.mode === 'solo' && G.game.match.starterId === u.id;
  // Si el admin no está, cualquiera que juegue puede hacer que la partida siga.
  const canContinue = () => isAdmin || isSoloOwner()
    || (G.game.match?.mode === 'multi' && !G.adminOnline() && engine.isParticipant(u.id));

  on('match:pause_toggle', () => engine.togglePause(u.id));
  on('admin:pause_toggle', () => {
    if (isAdmin || isSoloOwner() || (G.game.match?.adminPaused && canContinue())) engine.toggleAdminPause();
  });
  on('round:next', () => { if (canContinue()) { engine.nextRound(); emitState(); } });
  on('round:skip', () => { if (isAdmin || isSoloOwner()) engine.skip(); });
  on('match:reset', () => { if (isAdmin || isSoloOwner()) { engine.resetMatch(); emitState(); } });

  // ===== Eventos de prueba (se enrutan a la prueba activa) =====
  for (const event of ['player:answers', 'player:draft', 'player:basta', 'scramble:answer', 'step:answer']) {
    on(event, (payload) => engine.handleEvent(event, payload, u.id));
  }

  // ===== Salida y desconexión =====
  // Salir a propósito desde el lobby: deja de aparecer en la lista.
  on('player:leave', () => {
    if (!isAdmin && !engine.isParticipant(u.id)) G.game.players.delete(u.id);
    socket.disconnect(true);
  });
  socket.on('disconnect', () => {
    if (hasSocket(u.id)) return; // era una conexión vieja: ya ha vuelto con otra
    console.log(`💤 ${u.name} desconectado`);
    G.setDisconnected(u.id);
    engine.presenceChanged();
    watchAdmin();
    emitState();
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`🎮 ¡Basta! en http://localhost:${PORT} · IA: ${process.env.ANTHROPIC_API_KEY ? '✅' : '❌ falta ANTHROPIC_API_KEY'}`);
});
