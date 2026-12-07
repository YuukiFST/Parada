/** The name of a point that is not a stop or a listed place: the street under it, or a near stop. */
import type { Network } from '../../core/types';
import { distM, projectOnto, stopRest } from '../../state/plan';
import { mapBridge, recents } from '../../state/trip';
import { formatEndpoint } from '../../state/url';

export const PIN_DETAIL = 'ponto no mapa';
const PIN_NAME = 'Local no mapa';
/** A street farther than this does not name the point. */
const ON_STREET_M = 60;
/** A stop farther than this does not name the point. */
const NEAR_STOP_M = 500;

/** Names given this session, by the point's URL token, so a point keeps the name it was chosen by. */
const names = new Map<string, string>();

function streetName(at: { lat: number; lng: number }): string | null {
  let best: { name: string; d: number } | null = null;
  for (const s of mapBridge.streets()) {
    const d = projectOnto(s.line, at).offsetM;
    if (d <= ON_STREET_M && (!best || d < best.d)) best = { name: s.name, d };
  }
  return best && best.name;
}

function nearStopName(net: Network, at: { lat: number; lng: number }): string | null {
  let best: { name: string; d: number } | null = null;
  for (const s of net.stops) {
    const d = distM(s, at);
    if (d <= NEAR_STOP_M && (!best || d < best.d)) best = { name: s.nome, d };
  }
  return best && stopRest(best.name);
}

/** No request: the street comes from the map tiles on screen, the stop from the loaded network. */
export function pinPoint(net: Network | null, lat: number, lng: number) {
  const token = formatEndpoint({ kind: 'mapa', lat, lng });
  const recent = recents.peek().find((r) => r.token === token && r.name !== PIN_NAME)?.name;
  const name =
    names.get(token) ??
    recent ??
    streetName({ lat, lng }) ??
    (net && nearStopName(net, { lat, lng }));
  if (name && net) names.set(token, name);
  return { lat, lng, name: name ?? PIN_NAME, detail: PIN_DETAIL };
}
