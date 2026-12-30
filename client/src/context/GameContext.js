import React, { createContext, useContext, useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { useSocket } from './SocketContext';
import { useAuth } from './AuthContext';
import toast from 'react-hot-toast';

const Ctx = createContext(null);

// Reloj visible: { endsAt } corriendo o { frozenMs } en pausa. Lo pinta useTimeLeft.
const runClock = (ms) => (ms == null ? null : { endsAt: Date.now() + ms, frozenMs: null });
const stepMs = (step) => ((step?.seconds || 0) + (step?.extraSeconds || 0)) * 1000;

export function GameProvider({ children }) {
  const { socket } = useSocket();
  const { user } = useAuth();
  const [gameState, setGameState] = useState(null);
  const [phase, setPhase] = useState('lobby'); // lobby|instructions|playing|grace|collecting|validating|result|finished
  const [currentPrueba, setCurrentPrueba] = useState(null);
  const [instr, setInstr] = useState(null);          // { prueba, roundIndex, totalRounds, remaining, pausedBy, solo }
  const [roundData, setRoundData] = useState(null);  // contenido de Basta
  const [roundResult, setRoundResult] = useState(null); // { podium, standings, reveal, roundIndex, totalRounds, isLast }
  const [finalResult, setFinalResult] = useState(null);
  const [bastaInfo, setBastaInfo] = useState(null);
  const [clock, setClock] = useState(null);
  const [scoreboard, setScoreboard] = useState([]);
  const [forceSubmit, setForceSubmit] = useState(false);
  const [adminPaused, setAdminPaused] = useState(false);
  const [scrambleData, setScrambleData] = useState(null);
  const [scrambleCorrect, setScrambleCorrect] = useState(null);
  // Canal genérico de "pasos" de las pruebas.
  const [stepData, setStepData] = useState(null);
  const [stepReveal, setStepReveal] = useState(null);

  const roundRef = useRef({ roundIndex: 0, totalRounds: 1 }); // para la pantalla de juego
  const phaseRef = useRef(phase);
  useEffect(() => { phaseRef.current = phase; }, [phase]);

  const resetToLobby = useCallback(() => {
    setPhase('lobby'); setCurrentPrueba(null); setInstr(null); setRoundData(null);
    setRoundResult(null); setFinalResult(null); setBastaInfo(null); setForceSubmit(false);
    setAdminPaused(false); setScrambleData(null); setScrambleCorrect(null); setClock(null);
    setStepData(null); setStepReveal(null);
    try { localStorage.removeItem('basta_draft'); } catch { /* noop */ }
  }, []);

  useEffect(() => {
    if (!socket) return;

    // Volver a la pantalla exacta tras una desconexión.
    const restore = (data) => {
      setGameState(data.state);
      const m = data.match;
      if (!m) { resetToLobby(); return; }
      if (data.standings) setScoreboard(data.standings);
      roundRef.current = { roundIndex: m.roundIndex, totalRounds: m.totalRounds };
      setAdminPaused(!!data.adminPaused);

      if (data.instr) {
        setCurrentPrueba(data.instr.prueba.id); setInstr(data.instr); setPhase('instructions');
      } else if (data.play) {
        const p = data.play;
        setCurrentPrueba(p.prueba); setForceSubmit(false);
        setClock(data.clockMs == null ? null
          : data.adminPaused ? { frozenMs: data.clockMs } : runClock(data.clockMs));
        if (p.prueba === 'basta') {
          setRoundData({ ...p.content, round: m.roundIndex + 1, totalRounds: m.totalRounds, submitted: p.submitted, myAnswers: p.answers });
          setBastaInfo(p.bastaInfo || null);
        } else if (p.prueba === 'scramble') {
          setScrambleData(p.word || null); setScrambleCorrect(null);
        }
        setStepData(data.step ? { ...data.step, mine: p.mine } : null);
        setStepReveal(data.stepReveal || null);
        setPhase(p.stage || 'playing');
      } else if (data.result) {
        setRoundResult(data.result); setPhase('result');
      } else if (data.finished) {
        setFinalResult(data.finished); setPhase('finished');
      }
    };

    const handlers = {
      'game:state': (s) => {
        setGameState(s);
        if (!s.match && phaseRef.current !== 'lobby') resetToLobby();
      },
      reconnected: restore,
      'scoreboard:update': setScoreboard,
      'player:joined': ({ name }) => toast(`🎮 ${name} se ha unido`, { icon: '👋' }),
      'error:message': (m) => toast.error(m),
      'info:message': (m) => toast.success(m),
      'session:closed': ({ message }) => { toast(message, { icon: '🌙' }); resetToLobby(); },

      // ===== INSTRUCCIONES =====
      'round:instructions': (d) => {
        setCurrentPrueba(d.prueba.id);
        roundRef.current = { roundIndex: d.roundIndex, totalRounds: d.totalRounds };
        setInstr({ ...d, remaining: null, pausedBy: [] });
        setPhase('instructions'); setRoundResult(null); setBastaInfo(null); setForceSubmit(false);
        setAdminPaused(false); setScrambleCorrect(null); setClock(null);
        setScoreboard(d.standings || []);
      },
      'round:instr_tick': (d) => setInstr(prev => (prev ? { ...prev, remaining: d.remaining, pausedBy: d.pausedBy || [] } : prev)),

      // ===== JUEGO =====
      'round:play': (d) => {
        setCurrentPrueba(d.prueba); setPhase('playing'); setForceSubmit(false); setAdminPaused(!!d.adminPaused);
        setStepData(null); setStepReveal(null); setClock(null);
        const { roundIndex, totalRounds } = roundRef.current;
        if (d.prueba === 'basta') {
          setRoundData({ ...d.content, round: roundIndex + 1, totalRounds });
          if (d.content.endMode?.startsWith('fixed_')) setClock(runClock(parseInt(d.content.endMode.split('_')[1], 10) * 1000));
        } else if (d.prueba === 'scramble') {
          setScrambleData(null); setScrambleCorrect(null);
          setClock(runClock((d.content?.minutes || 2) * 60000));
        }
      },
      'step:show': (d) => { setStepData(d); setStepReveal(null); setClock(runClock(stepMs(d.step))); },
      'step:reveal': (d) => { setStepReveal(d); setClock(null); },

      // ===== BASTA =====
      'round:basta': (info) => { setBastaInfo(info); setPhase('grace'); setClock(runClock(info.graceMs)); },
      'round:force_submit': () => setForceSubmit(true),
      'round:collecting': () => { setPhase('collecting'); setClock(null); },
      'round:validating': () => setPhase('validating'),

      // ===== LETRAS LOCAS =====
      'scramble:word': (d) => { setScrambleData(d); setScrambleCorrect(null); },
      'scramble:correct': setScrambleCorrect,

      // ===== FIN DE RONDA / PARTIDA =====
      'round:result': (r) => {
        setRoundResult(r); setPhase('result'); setClock(null); setAdminPaused(false);
        try { localStorage.removeItem('basta_draft'); } catch { /* noop */ }
      },
      'round:skipped': () => toast('Prueba saltada', { icon: '⏭️' }),
      'match:finished': (r) => { setFinalResult(r); setPhase('finished'); setClock(null); },

      // ===== PAUSA =====
      'round:paused': (d) => { setAdminPaused(true); setClock(d.clockMs == null ? null : { frozenMs: d.clockMs }); },
      'round:resumed': (d) => { setAdminPaused(false); setClock(runClock(d.clockMs)); },
    };

    Object.entries(handlers).forEach(([e, fn]) => socket.on(e, fn));
    return () => Object.entries(handlers).forEach(([e, fn]) => socket.off(e, fn));
  }, [socket, resetToLobby]);

  const actions = useMemo(() => {
    const emit = (e, d) => socket?.emit(e, d);
    return {
      submitStep: (value) => emit('step:answer', value),
      // admin / lobby
      activate: () => emit('admin:activate'),
      deactivate: () => emit('admin:deactivate'),
      updateConfig: (c) => emit('admin:config', c),
      setProfile: (playerId, profile) => emit('admin:set_profile', { playerId, profile }),
      resetUsed: () => emit('admin:reset_used'),
      leave: () => emit('player:leave'),
      // partida
      startMatch: (cfg) => emit('match:start', cfg),
      nextRound: () => emit('round:next'),
      skipRound: () => emit('round:skip'),
      resetMatch: () => emit('match:reset'),
      pauseToggle: () => emit('match:pause_toggle'),
      adminPauseToggle: () => emit('admin:pause_toggle'),
      // juego
      pressBasta: (a) => emit('player:basta', a),
      submitAnswers: (a) => emit('player:answers', a),
      // volatile: sin conexión se descarta; al volver se manda la copia más reciente
      saveDraft: (a) => socket?.volatile.emit('player:draft', a),
      submitScramble: (a) => emit('scramble:answer', a),
    };
  }, [socket]);

  // Si el admin no está, cualquiera puede hacer que la partida siga.
  const adminOnline = gameState?.adminOnline !== false;
  const solo = gameState?.match?.mode === 'solo';
  const canContinue = user?.role === 'admin' || solo || !adminOnline;

  return <Ctx.Provider value={{
    gameState, phase, currentPrueba, instr, roundData, roundResult, finalResult,
    bastaInfo, clock, scoreboard, forceSubmit, adminPaused, adminOnline, canContinue,
    scrambleData, scrambleCorrect, stepData, stepReveal,
    ...actions, resetToLobby,
  }}>{children}</Ctx.Provider>;
}

export function useGame() { return useContext(Ctx); }
