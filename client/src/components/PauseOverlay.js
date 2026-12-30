import React from 'react';
import { useGame } from '../context/GameContext';

export default function PauseOverlay() {
  const { adminPaused, adminPauseToggle, canContinue } = useGame();
  if (!adminPaused) return null;
  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex flex-col items-center justify-center">
      <p className="font-display text-6xl font-bold text-white animate-pop">⏸️</p>
      <p className="font-display text-3xl font-bold text-white mt-2">Pausa</p>
      {canContinue && <button onClick={adminPauseToggle} className="mt-6 btn-green text-xl px-8 py-3">▶️ Reanudar</button>}
    </div>
  );
}
