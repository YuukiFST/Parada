/**
 * Hidden diagnostic view, opened with `?diag=loc`: every fix the device reported, its accuracy and
 * age, the verdict on it and the fix in use, for the owner to screenshot on a phone. It only reads
 * src/state/location.ts and sends nothing anywhere. Coordinates stay hidden until asked for.
 */
import { useSignal } from '@preact/signals';
import { haversineM } from '../../core/geo';
import { bestFix, locLog, locPhase, requestLocation, userPos } from '../../state/location';
import { ACCEPTED } from '../../state/locationWatch';

const time = (ms: number) =>
  new Date(ms).toLocaleTimeString('pt-BR', { hour12: false }) +
  `.${String(ms % 1000).padStart(3, '0')}`;

const ERR: Record<number, string> = { 1: 'negada', 2: 'indisponível', 3: 'tempo esgotado' };

export function LocDiag() {
  const coords = useSignal(false);
  const best = bestFix.value;
  const u = userPos.value;
  const rows = locLog.value;
  return (
    <section class="loc-diag" aria-labelledby="h-loc-diag">
      <div class="loc-head">
        <h2 id="h-loc-diag" class="loc-title">
          Diagnóstico da localização
        </h2>
        <button type="button" class="btn btn-quiet" onClick={requestLocation}>
          Pedir de novo
        </button>
      </div>
      <p class="loc-detail">
        Estado: <b>{locPhase.value}</b>; em uso:{' '}
        {u ? `${u.source}, ±${Math.round(u.accuracyM)} m` : 'nenhuma'}. Nada desta tela sai do
        aparelho.
      </p>
      <label class="loc-detail">
        <input
          type="checkbox"
          checked={coords.value}
          onChange={(e) => (coords.value = e.currentTarget.checked)}
        />{' '}
        Mostrar coordenadas
      </label>
      {coords.value && u && (
        <p class="loc-detail num" translate={false}>
          {u.lat.toFixed(5)}, {u.lng.toFixed(5)}
        </p>
      )}
      <div class="loc-diag-scroll">
        <table class="num">
          <thead>
            <tr>
              <th scope="col">Chegou</th>
              <th scope="col">Precisão</th>
              <th scope="col">Idade</th>
              <th scope="col">Da escolhida</th>
              <th scope="col">Veloc.</th>
              <th scope="col">Decisão</th>
            </tr>
          </thead>
          <tbody>
            {rows
              .slice()
              .reverse()
              .map((r, i) => (
                <tr key={rows.length - i}>
                  <td>{time(r.at)}</td>
                  {r.fix ? (
                    <>
                      <td>±{Math.round(r.fix.acc)} m</td>
                      <td>{((r.at - r.fix.t) / 1000).toFixed(1)} s</td>
                      <td>
                        {best
                          ? `${Math.round(haversineM(best.lat, best.lng, r.fix.lat, r.fix.lng))} m`
                          : '—'}
                      </td>
                      <td>{r.fix.speed === null ? '—' : `${r.fix.speed.toFixed(1)} m/s`}</td>
                      <td>
                        {r.verdict && ACCEPTED.has(r.verdict) ? 'aceita: ' : 'ignorada: '}
                        {r.verdict}
                      </td>
                    </>
                  ) : (
                    <td colSpan={5}>
                      erro {r.error} ({ERR[r.error ?? 0] ?? '?'}) {r.note}
                    </td>
                  )}
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
