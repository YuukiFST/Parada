# Contratos da fase 1 (r4)

Shared contracts of track 1A, landed before tracks 1B to 1H branch, so each track builds in parallel without touching another's files.
The specification is `docs/design/r4/LACUNAS-PONTOOS.md` (sections 3.a to 3.e; section 4 names each track's files).
Owner decisions applied (2026-12-05): five tabs "Linhas, Pontos, Ir para, Favoritos, Ajustes"; the theme control lives only in Ajustes; buses with an inferred line are counted apart as "N com linha provável", never as live; the notification permission is asked only when a rider turns an alert on, and the UI says alerts work only while the app is open; "Fale com a gente" links to `https://github.com/YuukiFST/Parada/issues`.

## Changes since the contracts commit

2026-12-06 (1A, shell step), all additions; no existing signature changed:
- `src/state/app.ts`: `lineCounts(lineId)` returns `{ reported, probable, byTrajeto }`, the buses on a line split into reported by the feed and inferred by the engine ("N com linha provável"), per trajeto by the engine's direction; reads `clock`, call it in render. 1B may use it in place of its own count.
- `src/state/app.ts`: `liveUnavailable` (signal) is true while `/api/vehicles` answers 429 or 5xx; `offlineNow()` and `feedStale` include it, so views fall back to the timetable as when offline. A view that words the offline case ("voltam com a internet") checks `liveUnavailable.value` first and says the live positions are unavailable instead; the chip, the live region and the notice already do.
- `src/state/router.ts`: `navDepth()` and `isTabRoot(r)` exported.
- `src/ui/Panel.tsx`: `openingSnap(view, current)`: Linhas, Ajustes and the chooser open at full, the line at peek, the stop at half, the rest lift peek to half; Back restores the snap an entry was left at. 1B and 1C set no snap.
- `src/ui/shortcuts.ts` (new, 1A): "/" and Esc, and `SHORTCUTS` for 1F's "Atalhos de teclado" (desktop only).
- The engine and the feed load as their own chunk (`loadRealtime` in `src/state/deps.ts`); `getEngine()` is still non-null whenever `network.value` is.

## Rules for every track

Only track 1A edits `src/ui/App.tsx`, `src/ui/Panel.tsx`, `src/state/router.ts`, `src/state/url.ts`, `src/state/layout.ts`, `src/state/recents.ts`, `src/state/prefs.ts`, `src/state/notify.ts`, `src/ui/MapCard.tsx`, `src/ui/StopRow.tsx`, `src/ui/LineChips.tsx`, `src/ui/views/shared/Search.tsx`, `src/ui/icons.tsx` and `src/ui/styles/app.css`.
Nobody edits `src/ui/common.tsx`.
A track that needs a change in a 1A file asks the lead; it does not edit the file in its branch.
A track that needs a new glyph draws it in its own file with `Svg` from `src/ui/icons.tsx`.
A track's CSS goes only into its own stylesheet, already created empty and imported by its view: `line.css` (1B), `stop.css` (1C), `lines.css` (1D), `stops.css` (1E), `settings.css` (1F).
Every value comes from `src/ui/styles/tokens.css` and `docs/DESIGN.md`; class names a track adds start with its view's prefix (`.line-`, `.stop-`, `.lines-`, `.stops-`, `.settings-`), so two stylesheets never style the same selector.
Engine, feed, plan and data files (`src/engine`, `src/realtime`, `src/plan`, `functions/`, `scripts/`, `public/data`) belong to tracks 1I and 1J and are read-only here.
Gates for every track: `pnpm check`, `pnpm build`, `pnpm e2e`; 1B, 1D and 1G also `pnpm perf --check`.

### The sheet's snaps (every view)

Every snap ends on a content boundary: a snap height never cuts a text line or a control (`docs/DESIGN.md` → Layout).
The peek is measured from the open view by `src/ui/Panel.tsx`: the handle plus the view's header block.
The header block ends at the last element marked `data-peek-end`, else at the view's `ViewHeader` (`.view-head`).
A view marks its header block's last element with `data-peek-end` (attribute, no value): 1B marks the direction selector, 1C the stop and vehicle header blocks, 1D and 1E get it from `SearchField`, 1F marks what Favoritos shows at rest.
No view sets a pixel height for a snap.
`e2e/specs/regression-dobra-recolhida.spec.ts` (1A) checks every tab and the line, stop and vehicle views at peek and half; a track whose view fails it fixes its marker, not the test.

## Shared signatures (track 1A)

### Routes and URLs (`src/state/router.ts`, `src/state/url.ts`)

```ts
export type Tab = 'lines' | 'stops' | 'go' | 'favs' | 'settings';
export const TABS: readonly Tab[];

export type Route =
  | { view: 'lines'; q?: string }                        // ?aba=linhas[&busca=]
  | { view: 'stops'; q?: string; categoria?: string }    // ?aba=pontos[&busca=][&categoria=]
  | { view: 'near'; to?: Endpoint }                      // ?aba=pontos&perto=1[&para=]
  | { view: 'go' }                                       // ?aba=ir
  | { view: 'favs' }                                     // ?aba=favoritos
  | { view: 'settings' }                                 // ?aba=ajustes
  | { view: 'line'; lineId: string; trajetoId?: string; horarios?: TimetableDay } // ?linha=&sentido=&horarios=
  | { view: 'stop'; stopId: string; to?: Endpoint; aPartir?: string }           // ?ponto=&para=&a_partir=HH:MM
  | { view: 'vehicle'; vehicleId: string }               // ?veiculo=
  | { view: 'place'; placeId: string }                   // ?lugar=
  | { view: 'trip'; to: Endpoint; from?: Endpoint; option?: string; walkM?: number }
  | ({ view: 'choose'; end: ChooseEnd } & TripParams);

export type TimetableDay = 'uteis' | 'sabado' | 'domingo';   // url.ts
export const isClock: (v: string) => boolean;                // url.ts, "01:00"

export const route: Signal<Route>;
export const activeTab: Signal<Tab>;            // the tab the bar marks (a detail view keeps its tab's)
export function tabOf(r: Route): Tab | null;
export function openingRoute(): Route;          // Favoritos with any favourite, else Linhas
export function navigate(r: Route, opts?: { replace?: boolean }): void;
export function goBack(): void;
export function openTab(t: Tab): void;          // a tab's root, its field emptied
export const hrefFor: (r: Route) => string;     // for <a href>; RouteLink in common.tsx uses it

export type FieldId = 'lines' | 'stops' | `choose:${ChooseEnd}`;
export const fieldOf: (r: Route) => FieldId | null;
export const queryOf: (f: FieldId) => string;   // reads the signal
export function setQuery(f: FieldId, q: string): void;
```

Each text field owns its query (owner's bug, 2026-12-06): read and write only your field's `FieldId`, never another's.
A cross-link that opens another tab with a query passes it in the route, `{ view: 'stops', q: 'Alencastro' }`, so the link stays an `<a href>` carrying `busca`.
Legacy URLs: `?aba=perto` opens `near`; `?busca=<q>` alone opens Linhas when `q` starts with a digit, else Pontos; no view opens `openingRoute()`.

### Layout (`src/state/layout.ts`)

```ts
export const sheetSnap: Signal<'peek' | 'half' | 'full'>;
export const measuredPeek: Signal<number | null>;   // set by Panel.tsx only
export const measuredHalf: Signal<number | null>;   // set by Panel.tsx only
export const peekPx: ReadonlySignal<number>;
export const mapCardPx: Signal<number>;             // phone map card height, 0 when none (set by MapCard)
export const reducedMotion: ReadonlySignal<boolean>; // system or Ajustes → "Reduzir animações"
export function mapPadding(l: { wide: boolean; sheetPx: number; navPx: number; safeTop: number; cardPx?: number }): MapPadding;
```

### Preferences (`src/state/prefs.ts`, localStorage `parada:ajustes`)

```ts
export type TextSize = 'normal' | 'grande' | 'maior';   // root font size 100, 112.5, 125 %
export type Contrast = 'auto' | 'alto';
export type MotionPref = 'auto' | 'reduzir';
export interface Prefs {
  v: 1; textSize: TextSize; contrast: Contrast;
  stopsOnMap: boolean; otherDirection: boolean; followOnOpen: boolean; motion: MotionPref;
}
export const DEFAULT_PREFS: Readonly<Prefs>;           // normal, auto, true, true, true, auto
export const prefs: Signal<Prefs>;
export const textSize, contrast, stopsOnMap, otherDirection, followOnOpen, motionPref: ReadonlySignal<…>;
export function setPref<K extends Exclude<keyof Prefs, 'v'>>(key: K, value: Prefs[K]): void;
```

The shell applies text size and contrast to `<html>` (`style.fontSize`, `data-contrast="alto"`, which `app.css` honours, and `prefers-contrast: more` on Automático); `reducedMotion` folds in `motion`; opening a bus starts following it only when `followOnOpen` is on.
The theme keeps `parada:tema` (`src/state/theme.ts`: `themePref`, `setThemePref(pref: 'system' | 'light' | 'dark')`) and the data saver keeps `parada:economia` (`src/state/saver.ts`: `saverOn`, `saveDataHint`, `setSaver(on)`).

### Recents (`src/state/recents.ts`, localStorage `parada:recentes`)

```ts
export const RECENTS_MAX = 8;
export interface Recents { v: 1; linhas: string[]; pontos: string[] }   // ids, newest first
export type RecentKind = 'linhas' | 'pontos';
export const recentViews: Signal<Recents>;
export function pushRecent(kind: RecentKind, id: string): void;
export function clearRecents(kind: RecentKind): void;                    // "Limpar"
```

The shell already records every line and stop view opened and drops ids the network no longer knows; tracks only read and clear.
Trip destinations are a different list: `recents` in `src/state/trip.ts`.

### Notifications (`src/state/notify.ts`, localStorage `parada:avisos`)

```ts
export const ALERT_TTL_MS = 2 * 60 * 60_000;           // a "Me avise" alert at a stop
export const ALERT_LEADS = [3, 5, 10] as const;  export type AlertLead = 3 | 5 | 10;
export type NotifyPermission = 'default' | 'granted' | 'denied' | 'unsupported';
export type AlertTrigger = 'ponto' | 'minutos';
export interface StopAlert { id: string; stopId: string; lineId: string; trajetoId: string; trigger: AlertTrigger; triggerStopId?: string; leadMin: AlertLead; server?: boolean; createdAt: number; firedAt?: number }
export const notifyPermission: Signal<NotifyPermission>;
export const alerts: Signal<readonly StopAlert[]>;
export const alertsAt: (stopId: string) => StopAlert[];
export const screenNotice: Signal<{ title: string; body: string; at: number } | null>;  // shown by the shell
export function requestNotify(): Promise<NotifyPermission>;   // only from the rider turning an alert on
export function addAlert(a: Omit<StopAlert, 'id' | 'createdAt' | 'firedAt'>): StopAlert;
export function cancelAlert(id: string): void;
export function markFired(id: string, at?: number): void;
export function expireAlerts(now?: number): void;
export function notify(title: string, body: string, opts?: { tag?: string; url?: string }): Promise<'notification' | 'vibrate' | 'screen'>;
```

When to fire is the caller's decision: a "confiável" prediction fires, an "aproximada" one says it may vary, and a bus whose line was inferred fires worded "linha provável" only when no bus with a reported line is coming (owner's decision, 2026-12-09).
With the app closed the server's fence fires instead (`docs/avisos.md`).

### Components

```tsx
// src/ui/MapCard.tsx: the floating card (phone, in the top bar, chip hidden) or inline header (desktop)
export interface MapCardProps {
  title: ComponentChildren; badge?: ComponentChildren; actions?: ComponentChildren;
  facts?: ComponentChildren; back?: boolean; translateTitle?: boolean;
}
export function MapCard(props: MapCardProps): JSX.Element | null;

// src/ui/StopRow.tsx: renders its own <li>; put it in <ul class="list">
export interface StopRowProps {
  stop: Stop; distance?: string | null; to?: Endpoint; route?: Route;
  star?: boolean; onUnstar?: (stopId: string) => void; meta?: ComponentChildren; label?: string;
}
export function StopRow(props: StopRowProps): JSX.Element;

// src/ui/LineChips.tsx
export function LineChips(props: { trajetoIds: readonly string[]; max?: number }): JSX.Element | null;
export const byLineNumber: (a: string, b: string) => number;   // 004 < 040 < 9xx < A02
export function lineNumbersOf(net: Network, trajetoIds: readonly string[]): string[];

// src/ui/views/shared/Search.tsx: the tab field (marks data-peek-end) and the interim unified results
export function SearchField(p: { field: 'lines' | 'stops'; label: string; placeholder: string; places?: boolean }): JSX.Element;
export function SearchResults(p: { field: 'lines' | 'stops'; empty: ComponentChildren }): JSX.Element;
```

### View entry points (rendered by `src/ui/App.tsx`, each its own chunk)

The export names and props below are fixed; a track changes what they render, not their signature.

| File | Export | Route |
| --- | --- | --- |
| `src/ui/views/Lines.tsx` | `LinesView()` | `lines` |
| `src/ui/views/Stops.tsx` | `StopsView({ categoria })`, `NearView({ to })` | `stops`, `near` |
| `src/ui/views/Place.tsx` | `PlaceView({ placeId })` | `place` |
| `src/ui/views/Go.tsx` | `GoView()` | `go` |
| `src/ui/views/Favs.tsx` | `FavsView()` | `favs` |
| `src/ui/views/Settings.tsx` | `SettingsView()` | `settings` |
| `src/ui/views/LineView.tsx` | `LineView({ lineId, trajetoId })` | `line` |
| `src/ui/views/StopView.tsx` | `StopView({ stopId, to })` | `stop` |
| `src/ui/views/VehicleView.tsx` | `VehicleView({ vehicleId })` | `vehicle` |

The line view's `horarios` and the stop view's `aPartir` are read from `route.value` inside the view, so `App.tsx` needs no change for them.

## Track 1B: line view, timetable, length, "linha provável" count

Owns `src/ui/views/LineView.tsx`, new `src/ui/views/line/Timetable.tsx`, `src/ui/styles/line.css` and `e2e/specs/line.spec.ts`.
Consumes `MapCard`, `Route` `line` with `trajetoId` and `horarios: TimetableDay`, `navigate(r, { replace: true })` for direction and day-type changes, `goBack`, and `sheetSnap` (the line opens at peek: ask 1A for the snap rule, do not set it in the view).
Marks the direction selector with `data-peek-end`, so the peek is the handle plus the selector.
Counts an engine-inferred bus apart, "1 com linha provável", never in the live count, and keeps every precision invariant of `AGENTS.md`.
Writes CSS only to `line.css`.
Must not touch the map (`src/map`, 1G), `StopView`, `VehicleView`, the shell files or `common.tsx`.

## Track 1C: stop grouping, header summary, "Mais tarde", "Me avise", vehicle at peek

Owns `src/ui/views/StopView.tsx`, new `src/ui/views/stop/Alert.tsx`, `src/ui/views/VehicleView.tsx`, `src/ui/styles/stop.css`, `e2e/specs/regression-toque-onibus.spec.ts` and new `e2e/specs/stop.spec.ts`.
Consumes `Route` `stop` with `aPartir` (validated by `isClock`), `navigate(r, { replace: true })` for "Mais tarde", `LineChips` for the stop header, `MapCard` for the vehicle's top card, and the whole `src/state/notify.ts` API.
Asks the notification permission only inside the "Ativar aviso" handler (`requestNotify`), says under the form whether the alert arrives with Parada closed (`docs/avisos.md`), words an inferred line "linha provável", and fires once (`markFired`).
Marks the stop and vehicle header blocks with `data-peek-end`.
Writes CSS only to `stop.css`.
Must not touch `LineView`, the shell files, `common.tsx` or `src/state/notify.ts` (ask 1A for a change).

## Track 1D: lines browser (Linhas)

Owns `src/ui/views/Lines.tsx`, new `src/state/lineList.ts`, `src/ui/styles/lines.css`, new `e2e/specs/lines.spec.ts` and the line part of `e2e/specs/search.spec.ts`.
Consumes `SearchField({ field: 'lines', label: 'Buscar linha ou carro', placeholder: 'Ex.: 604, CPA ou Coxipó…' })`, `queryOf('lines')`, `recentViews.value.linhas`, `clearRecents('linhas')`, `favorites` and `toggleFavLine` from `src/state/app.ts`, `byLineNumber`, `ensureSchedules` and `RouteLink`.
Replaces `SearchResults` in `Lines.tsx` with its own list; the cross-link to Pontos is `<RouteLink to={{ view: 'stops', q }}>`.
Counts live buses only for favourite lines, which are already polled; the list makes no `/api/vehicles` request.
Writes CSS only to `lines.css`.
Must not touch `Stops.tsx`, `src/ui/views/shared/Search.tsx`, the shell files or `common.tsx`.

## Track 1E: Pontos, categories, Consultados, place view, chips on rows

Owns `src/ui/views/Stops.tsx`, `src/ui/views/Place.tsx`, `src/ui/styles/stops.css`, `e2e/specs/location.spec.ts` and new `e2e/specs/stops.spec.ts`.
Consumes `SearchField({ field: 'stops', label: 'Buscar ponto, rua ou lugar', placeholder: 'Ex.: Alencastro, UFMT ou Rua 13 de Junho…', places: true })`, `queryOf('stops')`, `StopRow`, `LineChips`, `recentViews.value.pontos`, `clearRecents('pontos')`, `Route` `stops` with `categoria`, `near` and `place`, `placesModule` and `ensurePlaces` from `src/state/trip.ts` (`placeById`, `findPlaces`, `placeMeta`, `kindLabel`), and `OSM_ATTRIBUTION`.
Search place rows open `{ view: 'place', placeId }` instead of the trip; the cross-link to Linhas is `<RouteLink to={{ view: 'lines', q }}>`.
Shows distance only, labelled "em linha reta", never walking minutes.
Writes CSS only to `stops.css`.
Must not touch `src/plan` (the `farmacia` kind is 1I's), `Lines.tsx`, the shell files or `common.tsx`.

## Track 1F: Ajustes, Favoritos, Ir para, install, contact

Owns `src/ui/views/Settings.tsx`, `src/ui/views/Favs.tsx`, `src/ui/views/Go.tsx`, `src/state/theme.ts`, `src/ui/styles/settings.css`, `e2e/specs/theme.spec.ts`, `e2e/specs/favorites.spec.ts` and `e2e/specs/offline.spec.ts`.
Consumes the whole `src/state/prefs.ts` API (`prefs`, `setPref`), `themePref` and `setThemePref`, `saverOn`, `saveDataHint` and `setSaver`, `locStatus` and `requestLocation`, `saved` and `recents` from `src/state/trip.ts`, `recentViews`, `favorites`, `StopRow` (with `onUnstar` for undo) and `notifyPermission`.
"Fale com a gente" and "Informar um problema" link to `https://github.com/YuukiFST/Parada/issues`; "Instalar na tela inicial" shows only after `beforeinstallprompt`, the iPhone steps otherwise.
Keeps the "Tema" control in Ajustes only; Favoritos keeps a `data-peek-end` element at the end of what it shows at rest.
Writes CSS only to `settings.css`.
Must not touch `src/state/prefs.ts`, `src/state/saver.ts`, the shell files or `common.tsx`.

## Track 1G: map (terminals, stops switch, other direction, follow, reduced motion)

Owns `src/map/controller.ts` and `src/map/layers.ts`.
Consumes `stopsOnMap`, `otherDirection` and `followOnOpen` from `src/state/prefs.ts`, `reducedMotion` (already folds in the Ajustes override), and `mapCardPx`, passed as `mapPadding({ …, cardPx: mapCardPx.value })` so a fit or follow centres under the map card.
Draws terminals (stops with 8 or more lines) larger and from zoom 11, from `network.json`, with no new request.
Has no CSS file and no e2e spec of its own; its gate adds `pnpm perf --check`.
Must not touch `src/state`, `src/ui` or `common.tsx`.

## Track 1H: trip leave-time

Owns `src/ui/trip/TripDetail.tsx` and new `src/ui/trip/leave.ts`.
Consumes `notify` and `notifyPermission` from `src/state/notify.ts`, for "Desça no próximo ponto".
The leave-time alert was removed on 2026-12-10: see "Hora de sair" in `docs/avaliacao-previsoes.md`.
Says "Saia às HH:MM" with the `Planned` face on the timetable, and no leave time for a live bus, its line reported or inferred: "Saia em N min" and "Saia por volta de HH:MM · linha provável" were removed on 2026-12-11 for the same reason.
Writes CSS only to `src/ui/styles/plan.css`, under a `.leave-` prefix.
Owns no e2e spec yet; it adds `e2e/specs/leave.spec.ts`.
Must not touch `src/ui/trip/Choose.tsx` (1A changed it for the per-field query), `src/plan` or the shell files.

## Track 1A (shell): what stays with it

Owns the files in "Rules for every track", the e2e specs `shell.spec.ts`, `url.spec.ts`, `back.spec.ts`, `keyboard.spec.ts`, `alignment.spec.ts`, `scope.spec.ts`, `trip.spec.ts`, `subpath.spec.ts`, `regression-busca-fria.spec.ts`, `regression-estilo-vidro.spec.ts`, `regression-viagem-localizacao-aproximada.spec.ts`, `regression-dobra-recolhida.spec.ts` and `regression-campo-proprio.spec.ts`, and `e2e/support/`.
Also owns `src/state/deps.ts`, `src/state/realtimeDeps.ts`, `src/ui/shortcuts.ts`, `e2e/specs/regression-feed-indisponivel.spec.ts` and the `ttu` group of `.perf/` (recorded, not ratcheted).
