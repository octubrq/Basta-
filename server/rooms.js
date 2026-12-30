const { CATEGORY_POOL } = require('./categories');

// Estado global (sala única controlada por el admin). La lógica de la partida
// vive en engine.js; aquí solo el estado de jugadores, la puerta y la config.
const game = {
  active: false,        // puerta abierta para jugadores (multijugador)
  players: new Map(),   // id -> { id, name, connected, totalScore, role, solo, profile }
  config: {             // parámetros de las pruebas (ajustables por el admin)
    categoriesPerRound: 6,
    mode: 'classic',    // classic | combo (Basta)
    endMode: 'basta_5s',
    scrambleMinutes: 2,
    scrambleDifficulty: 'medium',
    pistasDifficulty: 'medium',  // easy | medium | hard (Pistas Progresivas)
    cadenaLetters: 1,            // 1 | 2 (Categoría en cadena: enlazar por N últimas letras)
    handicapPercent: 50,         // ventaja de puntos para niño/mayor (0-100 → x1.0-x2.0)
    handicapSeconds: 5,          // segundos extra para niño/mayor en pruebas simultáneas
    avoidRepeats: true,          // true = no repetir preguntas ya salidas · false = aleatorio libre
  },
  match: null,          // partida en curso (la crea engine.js)
  categoryPool: { ...CATEGORY_POOL },
};

function getState() {
  const m = game.match;
  return {
    active: game.active,
    config: game.config,
    pruebas: require('./pruebas').metaList(),
    match: m ? { mode: m.mode, state: m.state, starterId: m.starterId } : null,
    adminOnline: adminOnline(),
    players: [...game.players.values()].map(p => ({
      id: p.id, name: p.name, connected: p.connected,
      totalScore: p.totalScore, role: p.role, solo: !!p.solo, profile: p.profile || 'normal',
    })),
  };
}

function adminOnline() {
  return [...game.players.values()].some(p => p.role === 'admin' && p.connected);
}

// Alta o vuelta de un jugador. Desconectarse nunca lo borra: conserva puntos y perfil.
function addPlayer(user) {
  const p = game.players.get(user.id);
  if (p) { p.connected = true; p.name = user.name; p.solo = !!user.solo; return p; }
  const created = {
    id: user.id, name: user.name, connected: true, totalScore: 0,
    role: user.role || 'player', solo: !!user.solo, profile: 'normal',
  };
  game.players.set(user.id, created);
  return created;
}

function setDisconnected(id) {
  const p = game.players.get(id);
  if (p) p.connected = false;
}

module.exports = { game, getState, adminOnline, addPlayer, setDisconnected };
