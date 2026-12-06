import type { JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { ensureTrip, tripModule, type TripModule } from '../state/trip';
import { Empty, Loading } from './common';

/** Renders a part of the lazy trip chunk, loading it on first use. */
export function Trip({ children }: { children: (m: TripModule) => JSX.Element | null }) {
  const m = tripModule.value;
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!m) ensureTrip().catch(() => setFailed(true));
  }, [m]);
  if (m) return children(m);
  return failed ? (
    <Empty>Não foi possível abrir o “Como chegar”. Verifique sua conexão.</Empty>
  ) : (
    <Loading>Calculando opções…</Loading>
  );
}
