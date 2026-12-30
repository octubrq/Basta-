import { useEffect, useState } from 'react';

// Segundos que quedan de un reloj { endsAt, frozenMs }. Se calcula con la hora
// real, no restando de uno en uno: con el móvil bloqueado los contadores se paran.
// `hideMs` es la parte que este jugador no tiene (los segundos extra de niño/mayor).
export function useTimeLeft(clock, hideMs = 0) {
  const read = () => {
    if (!clock) return 0;
    const ms = clock.frozenMs ?? (clock.endsAt - Date.now());
    return Math.max(0, Math.ceil((ms - hideMs) / 1000));
  };
  const [, tick] = useState(0);
  useEffect(() => {
    if (!clock || clock.frozenMs != null) return;
    const id = setInterval(() => tick(n => n + 1), 250);
    return () => clearInterval(id);
  }, [clock]);
  return read();
}
