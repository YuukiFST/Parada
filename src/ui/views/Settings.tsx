/**
 * Ajustes tab (track 1F; docs/design/r4/LACUNAS-PONTOOS.md, 3.b). Sections in the spec's order:
 * Aparência, Mapa, Uso de dados, Localização, Lugares salvos, App, Sobre os dados, Fale com a gente.
 * Every control states what it changes; nothing here makes a request.
 */
import '../styles/settings.css';
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { OSM_ATTRIBUTION } from '../../plan/places-codec';
import { feedInfo, network } from '../../state/app';
import { locPhase, locStatus, requestLocation, userPos } from '../../state/location';
import { prefs, setPref, type Contrast, type TextSize } from '../../state/prefs';
import { saveDataHint, saverOn, saverPref, setSaver } from '../../state/saver';
import {
  appInstalled,
  installPrompt,
  setThemePref,
  themePref,
  type ThemePref,
} from '../../state/theme';
import { formatYmd } from '../../state/time';
import { saved, setSaved } from '../../state/trip';
import { accuracyLabel, locMessage } from '../location/locationCopy';
import { RouteLink, ViewHeader } from '../common';
import { IconHome, IconPlace } from '../icons';

export const ISSUES_URL = 'https://github.com/YuukiFST/Parada/issues';

// ---------------------------------------------------------------- shared controls

/** A choice of 2 or 3 drawn as the segmented switch: radios, so arrows move the choice. */
function Segmented<T extends string>({
  title,
  name,
  value,
  options,
  onChange,
  hint,
}: {
  title: string;
  name: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (v: T) => void;
  hint?: ComponentChildren;
}) {
  const hintId = hint ? `${name}-hint` : undefined;
  return (
    <fieldset class="saver-pick settings-field" aria-describedby={hintId}>
      <legend class="settings-label">{title}</legend>
      <div class={`seg-switch${options.length === 3 ? ' settings-seg3' : ''}`}>
        {options.map(([v, text]) => (
          <label key={v}>
            <input
              type="radio"
              class="sr-only"
              name={name}
              checked={value === v}
              onChange={() => onChange(v)}
            />
            {text}
          </label>
        ))}
      </div>
      {hint && (
        <p class="hint settings-hint" id={hintId}>
          {hint}
        </p>
      )}
    </fieldset>
  );
}

/** A row-wide on/off switch: constant name, the state in `aria-pressed` (rule/toggle-name). */
function Switch({
  label,
  on,
  onToggle,
  hint,
}: {
  label: string;
  on: boolean;
  onToggle: () => void;
  hint: string;
}) {
  return (
    <li>
      <button type="button" class="settings-switch" aria-pressed={on} onClick={onToggle}>
        <span class="settings-switch-text">
          <span>{label}</span>
          <span class="muted small">{hint}</span>
        </span>
        <span class="settings-switch-track" aria-hidden="true">
          <span class="settings-switch-knob" />
        </span>
      </button>
    </li>
  );
}

function Section({ title, children }: { title: string; children: ComponentChildren }) {
  const id = `ajustes-${title.toLowerCase().replace(/[^a-z]+/g, '-')}`;
  return (
    <section class="settings-section" aria-labelledby={id}>
      <h3 class="section-title" id={id}>
        {title}
      </h3>
      {children}
    </section>
  );
}

// ---------------------------------------------------------------- Aparência

const THEMES: readonly (readonly [ThemePref, string])[] = [
  ['system', 'Sistema'],
  ['light', 'Claro'],
  ['dark', 'Escuro'],
];
const SIZES: readonly (readonly [TextSize, string])[] = [
  ['normal', 'Normal'],
  ['grande', 'Grande'],
  ['maior', 'Maior'],
];
const CONTRASTS: readonly (readonly [Contrast, string])[] = [
  ['auto', 'Automático'],
  ['alto', 'Alto'],
];

function Appearance() {
  const p = prefs.value;
  return (
    <Section title="Aparência">
      <Segmented
        title="Tema"
        name="tema"
        value={themePref.value}
        options={THEMES}
        onChange={setThemePref}
        hint={
          themePref.value === 'system' ? 'Segue o modo claro ou escuro do aparelho.' : undefined
        }
      />
      <Segmented
        title="Tamanho do texto"
        name="texto"
        value={p.textSize}
        options={SIZES}
        onChange={(v) => setPref('textSize', v)}
      />
      <Segmented
        title="Contraste"
        name="contraste"
        value={p.contrast}
        options={CONTRASTS}
        onChange={(v) => setPref('contrast', v)}
        hint={
          p.contrast === 'alto'
            ? 'Textos secundários e bordas na cor do texto principal.'
            : 'Segue o ajuste de contraste do aparelho.'
        }
      />
    </Section>
  );
}

// ---------------------------------------------------------------- Mapa

function MapPrefs() {
  const p = prefs.value;
  return (
    <Section title="Mapa">
      <ul class="list settings-switches">
        <Switch
          label="Pontos no mapa"
          on={p.stopsOnMap}
          onToggle={() => setPref('stopsOnMap', !p.stopsOnMap)}
          hint={
            p.stopsOnMap
              ? 'Aparecem ao aproximar o mapa; os terminais, sempre.'
              : 'Só os pontos da linha ou do ponto aberto.'
          }
        />
        <Switch
          label="Mostrar o outro sentido"
          on={p.otherDirection}
          onToggle={() => setPref('otherDirection', !p.otherDirection)}
          hint="Numa linha aberta, o trajeto de volta em cinza."
        />
        <Switch
          label="Seguir o ônibus ao abrir"
          on={p.followOnOpen}
          onToggle={() => setPref('followOnOpen', !p.followOnOpen)}
          hint="O mapa acompanha o ônibus que você abrir."
        />
        <Switch
          label="Reduzir animações"
          on={p.motion === 'reduzir'}
          onToggle={() => setPref('motion', p.motion === 'reduzir' ? 'auto' : 'reduzir')}
          hint={
            p.motion === 'reduzir'
              ? 'O mapa e o painel mudam sem movimento.'
              : 'Desligado: segue o ajuste do aparelho.'
          }
        />
      </ul>
    </Section>
  );
}

// ---------------------------------------------------------------- Uso de dados

function DataUse() {
  const on = saverOn.value;
  const byBrowser = on && saverPref.value === null && saveDataHint.value;
  return (
    <Section title="Uso de dados">
      <Segmented
        title="Economia de dados"
        name="economia"
        value={on ? 'on' : 'off'}
        options={[
          ['off', 'Desligada'],
          ['on', 'Ligada'],
        ]}
        onChange={(v) => setSaver(v === 'on')}
        hint={
          on ? (
            <>
              {byBrowser && 'Seu navegador pediu economia de dados. '}
              As posições ao vivo chegam a cada 1&nbsp;min, em vez de a cada atualização da fonte
              (cerca de 16&nbsp;s), e o app usa as fontes de letra do aparelho.
            </>
          ) : (
            'Ligue para receber as posições a cada 1 min e não baixar as fontes de letra do app.'
          )
        }
      />
    </Section>
  );
}

// ---------------------------------------------------------------- Localização

type Perm = 'granted' | 'denied' | 'prompt' | 'unknown';

/** The browser's own permission state, read without prompting; follows changes made outside. */
function usePermission(): Perm {
  const [perm, setPerm] = useState<Perm>('unknown');
  useEffect(() => {
    let status: PermissionStatus | null = null;
    let live = true;
    const onChange = () => status && setPerm(status.state);
    navigator.permissions
      ?.query({ name: 'geolocation' })
      .then((s) => {
        if (!live) return;
        status = s;
        setPerm(s.state);
        s.addEventListener('change', onChange);
      })
      .catch(() => {
        /* no Permissions API: the session's own state speaks */
      });
    return () => {
      live = false;
      status?.removeEventListener('change', onChange);
    };
  }, []);
  return perm;
}

function Location() {
  const perm = usePermission();
  const phase = locPhase.value;
  const pos = userPos.value;
  const st = locStatus.value;
  const state: 'granted' | 'denied' | 'prompt' =
    phase === 'denied' || perm === 'denied'
      ? 'denied'
      : perm === 'granted' || st === 'ok'
        ? 'granted'
        : 'prompt';
  const word =
    state === 'granted'
      ? 'Permitida'
      : state === 'denied'
        ? 'Bloqueada no navegador'
        : 'Ainda não pedida';
  const steps = state === 'denied' ? locMessage('denied', null)?.detail : undefined;
  return (
    <Section title="Localização">
      <p class="settings-state">
        <span class="settings-label">Permissão</span>
        <span class="settings-value">{word}</span>
      </p>
      {pos && (
        <p class="settings-state">
          <span class="settings-label">Precisão agora</span>
          <span class="settings-value num">
            {pos.source === 'manual' ? 'escolhida por você' : accuracyLabel(pos.accuracyM)}
          </span>
        </p>
      )}
      {steps && <p class="hint settings-hint">{steps}</p>}
      {state === 'prompt' && (
        <button
          type="button"
          class="btn btn-quiet settings-btn"
          disabled={st === 'pending'}
          onClick={requestLocation}
        >
          {st === 'pending' ? 'Procurando sua localização…' : 'Permitir localização'}
        </button>
      )}
      <p class="hint settings-hint">
        Sua localização fica no aparelho: serve para mostrar pontos perto e calcular caminhos.
      </p>
    </Section>
  );
}

// ---------------------------------------------------------------- Lugares salvos

function SavedPlaces() {
  const s = saved.value;
  return (
    <Section title="Lugares salvos">
      <ul class="list" aria-label="Lugares salvos">
        {(['casa', 'trabalho'] as const).map((w) => {
          const p = s[w];
          const label = w === 'casa' ? 'Casa' : 'Trabalho';
          const Icon = w === 'casa' ? IconHome : IconPlace;
          return (
            <li key={w} class={p ? 'settings-pair' : undefined}>
              <RouteLink
                class="row"
                to={{ view: 'choose', end: w }}
                aria-label={p ? `${label}: ${p.name}. Alterar ${w}` : `Definir ${w}`}
              >
                <span class="row-icon" aria-hidden="true">
                  <Icon size={20} stroke={1.5} />
                </span>
                <span class="row-main">
                  <span>{p ? label : `Definir ${w}`}</span>
                  <span class="muted small" translate={p ? false : undefined}>
                    {p ? p.name : 'Para ir até lá com um toque em Ir para.'}
                  </span>
                </span>
              </RouteLink>
              {p && (
                <button
                  type="button"
                  class="link-btn"
                  aria-label={`Remover ${w}`}
                  onClick={() => setSaved(w, null)}
                >
                  Remover
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <p class="hint settings-hint">
        Toque num lugar para alterar. Ficam só neste aparelho e nunca vão para um link.
      </p>
    </Section>
  );
}

// ---------------------------------------------------------------- App

const isIos = (): boolean =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);

/** package.json's version and the short commit (VITE_APP_VERSION, vite.config.ts), else the data hash. */
function versionText(): string {
  const env = import.meta.env as Record<string, unknown>;
  const app = env.VITE_APP_VERSION;
  const data = env.VITE_DATA_VERSION;
  if (typeof app === 'string' && app) return app;
  if (typeof data === 'string' && data) return `dados ${data.slice(0, 8)}`;
  return 'desenvolvimento';
}

function AppSection() {
  const prompt = installPrompt.value;
  const done = appInstalled.value;
  return (
    <Section title="App">
      {done ? (
        <p class="hint settings-hint">O Parada já está instalado neste aparelho.</p>
      ) : prompt ? (
        <>
          <button
            type="button"
            class="btn settings-btn"
            onClick={() => {
              void prompt.prompt();
              void prompt.userChoice.then((c) => {
                installPrompt.value = null;
                if (c.outcome === 'accepted') appInstalled.value = true;
              });
            }}
          >
            Instalar na tela inicial
          </button>
          <p class="hint settings-hint">Abre como um app, sem a barra do navegador.</p>
        </>
      ) : isIos() ? (
        <p class="hint settings-hint">
          No iPhone, pelo Safari: toque em Compartilhar e depois em Adicionar à Tela de Início.
        </p>
      ) : (
        <p class="hint settings-hint">
          Para instalar, abra o menu do navegador e procure Instalar app ou Adicionar à tela
          inicial.
        </p>
      )}
      <p class="settings-state">
        <span class="settings-label">Versão</span>
        <span class="settings-value settings-mono" translate={false}>
          {versionText()}
        </span>
      </p>
    </Section>
  );
}

// ---------------------------------------------------------------- Sobre os dados

const dateFmt = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'America/Cuiaba',
});

function AboutData() {
  const net = network.value as (typeof network.value & { builtAt?: string }) | null;
  const f = feedInfo.value;
  const built = net?.builtAt ? new Date(net.builtAt) : null;
  return (
    <Section title="Sobre os dados">
      <dl class="settings-facts">
        <div>
          <dt>Posições</dt>
          <dd>
            Do sistema da MTU, com atraso de 30 a 60&nbsp;s. O Parada projeta o ônibus para frente,
            mas uma freada ou um desvio só aparece na posição seguinte.
          </dd>
        </div>
        <div>
          <dt>Previsões</dt>
          <dd>
            Calculadas pelo Parada a partir das posições. Ônibus sem linha informada só entram como
            “linha provável”, e a previsão deles nunca passa de aproximada.
          </dd>
        </div>
        <div>
          <dt>Horários</dt>
          <dd>
            Tabela da MTU no primeiro ponto; nos outros, estimados pela distância. Feriados seguem a
            tabela do dia da semana.
          </dd>
        </div>
        <div>
          <dt>Rede</dt>
          <dd>
            {built && !Number.isNaN(built.getTime()) ? (
              <>
                Rede de <span class="num">{dateFmt.format(built)}</span>
                {f && /^\d{8}$/.test(f.end) && (
                  <>
                    , válida até <span class="num">{formatYmd(f.end)}</span>
                  </>
                )}
                .
              </>
            ) : network.value ? (
              'Data da rede não informada.'
            ) : (
              'Carregando a rede…'
            )}{' '}
            Linhas, pontos e horários funcionam sem internet; as posições, não.
          </dd>
        </div>
        <div>
          <dt>Limites conhecidos</dt>
          <dd>
            De metade a dois terços dos ônibus chegam sem a linha. Alguns trajetos do cadastro da
            MTU têm pontos fora do lugar, e a previsão neles pode errar.
          </dd>
        </div>
        <div>
          <dt>Mapa e lugares</dt>
          <dd>
            Mapa da OpenFreeMap.{' '}
            <a class="settings-link" href={OSM_ATTRIBUTION.copyrightUrl} rel="noopener">
              {OSM_ATTRIBUTION.text}
            </a>
            .{' '}
            <a class="settings-link" href={OSM_ATTRIBUTION.fixTheMapUrl} rel="noopener">
              Corrigir o mapa
            </a>
          </dd>
        </div>
      </dl>
    </Section>
  );
}

// ---------------------------------------------------------------- Fale com a gente

function Contact() {
  return (
    <Section title="Fale com a gente">
      <p class="hint settings-hint">
        Ônibus que sumiu, ponto no lugar errado, horário que não bate ou uma ideia: conte pelo
        GitHub (é preciso uma conta para escrever).
      </p>
      <a class="link-btn settings-ext" href={ISSUES_URL} rel="noopener" target="_blank">
        Informar um problema
      </a>
    </Section>
  );
}

export function SettingsView() {
  return (
    <>
      <ViewHeader title="Ajustes" back={false} />
      <Appearance />
      <MapPrefs />
      <DataUse />
      <Location />
      <SavedPlaces />
      <AppSection />
      <AboutData />
      <Contact />
    </>
  );
}
