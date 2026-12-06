/**
 * Ajustes tab (track 1F owns it from here; docs/design/r4/CONTRATOS.md). Contracts stub: "Tema"
 * (moved from the floating button, owner 2026-12-05) and "Economia de dados" (moved from Início).
 */
import '../styles/settings.css';
import { saverOn, setSaver } from '../../state/saver';
import { setThemePref, themePref, type ThemePref } from '../../state/theme';
import { ViewHeader } from '../common';

const THEMES: readonly (readonly [ThemePref, string])[] = [
  ['system', 'Sistema'],
  ['light', 'Claro'],
  ['dark', 'Escuro'],
];

/** "Tema": three radios drawn as the segmented switch. */
function ThemePick() {
  const pref = themePref.value;
  return (
    <fieldset class="saver-pick">
      <legend class="section-title">Tema</legend>
      <div class="seg-switch">
        {THEMES.map(([value, text]) => (
          <label key={value}>
            <input
              type="radio"
              class="sr-only"
              name="tema"
              checked={pref === value}
              onChange={() => setThemePref(value)}
            />
            {text}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * "Economia de dados": two radios drawn as a segmented switch, so the state reads on the control
 * itself (r2 audit, F5), and what it costs in freshness said under it.
 */
function SaverToggle() {
  const on = saverOn.value;
  return (
    <fieldset class="saver-pick" aria-describedby="saver-hint">
      <legend class="section-title">Economia de dados</legend>
      <div class="seg-switch">
        {(
          [
            [false, 'Desligada'],
            [true, 'Ligada'],
          ] as const
        ).map(([value, text]) => (
          <label key={text}>
            <input
              type="radio"
              class="sr-only"
              name="economia"
              checked={on === value}
              onChange={() => setSaver(value)}
            />
            {text}
          </label>
        ))}
      </div>
      <p class="hint" id="saver-hint">
        {on
          ? 'As posições ao vivo chegam a cada 1 min, em vez de a cada 15 a 30 s.'
          : 'Ligue para receber as posições a cada 1 min e gastar menos internet.'}
      </p>
    </fieldset>
  );
}

export function SettingsView() {
  return (
    <>
      <ViewHeader title="Ajustes" back={false} />
      <ThemePick />
      <SaverToggle />
    </>
  );
}
