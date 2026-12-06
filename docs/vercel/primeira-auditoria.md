# First audit: `src/ui/views/StopView.tsx`

Dry run of the `product-design` review on 2026-12-05, read-only: nothing in `src/` was changed.
Checked against `.agents/skills/product-design/references/rules.md` and the vendored `.agents/skills/web-design-guidelines/references/command.md`.
Scope: `StopView.tsx` as it stood that day, plus the components and CSS it renders (`src/ui/common.tsx`, `src/ui/styles/app.css`).
Every finding was read from source; none was verified in a rendered screen, so each one marked "render" needs a look at 390 px before it is acted on.
Line numbers refer to that day's files; the UI engineer is redesigning these paths, so re-check each line before fixing.

Result: 15 findings (1 P1, 5 P2, 9 P3), 18 rules passed.

## Findings

### P1

1. **`StopView.tsx:141` · `rule/live-label-true`** · The "ao vivo" tag sits in the section heading in every state: while loading ("Buscando ônibus…"), offline ("Sem conexão…") and when no bus is coming. The rider sees "Próximos ônibus ao vivo" above a message saying there is no live data. Fix: render the tag only when `list.length > 0`, or change the heading per state.

### P2

2. **`StopView.tsx:149-154`, `190` · `rule/no-dead-end`** · After the day's last departure, the live list is empty and so is the planned list: `nextPlanned` looks only at today's departures and yesterday's that run past midnight (`src/state/schedule.ts:56-57`). The rider gets "Nenhum ônibus a caminho deste ponto agora." and nothing else. Fix: say the service has ended and show the first planned departure of the next day, or link each line to its timetable.
3. **`StopView.tsx:77-83`, `164-167`, `202-206` · `rule/links-are-links`** · Line chips, live rows and planned rows open another view with `<button onClick={navigate}>`. The routes already have URLs (`?linha=`, `?veiculo=`, `src/state/url.ts`), but a rider cannot long-press to share a line or open it in a new tab. Fix: render `<a href>` with the URL the router builds, keep the click handler and `preventDefault` for in-app navigation.
4. **`StopView.tsx:85-89`, `app.css:602-617` · `rule/long-content` · render** · For duplicated line numbers (409, 706, A07) the plate text becomes `numero·<first destination>`; `.badge` has a minimum width but no maximum, no wrapping and no truncation, so a long destination widens one chip past the row on a narrow phone. Fix: keep the plate to the number and put the direction in the chip's accessible name and a second line, or clamp it.
5. **`StopView.tsx:115`, `200` · `docs/vercel/design.md` → "Frame the audience's job" ("show the current and total counts")** · Live arrivals are cut at 20 and planned rows at 12 with no count and no way to see the rest. At a terminal served by more than 12 lines with no live bus, lines disappear silently. Fix: show "12 de 17 linhas" with a control to show all, or drop the cap where the list is short enough.
6. **`app.css:930-933`, `934-947`, `1001-1009` (rendered by `StopView.tsx:141`, `194`, `178`, `220`) · `rule/token-only`; `docs/vercel/design.md` → "Typography and rhythm" ("never use tiny gray copy")** · `.planned-tag` is 11 px and `.tag-live`, `.tag-planned`, `.tag-probable` are 12 px: below the smallest type token (`--text-caption`, 13 px) and, except `.tag-live`, in secondary grey. These tags carry the difference between live and planned, the most important distinction on the screen, at the size least legible outdoors. Fix: use `--text-caption` at least; the UI engineer decides.

### P3

7. **`StopView.tsx:143-154` · `rule/aria-live`** · The swap from "Buscando ônibus…" to the list or to "Nenhum ônibus a caminho deste ponto agora." is not announced. Feed-level changes are already announced by the status chip (`src/ui/App.tsx:62`, `role="status"`), so only the stop's own outcome is silent. Fix: a polite live region around the hint only, not around the ticking list.
8. **`StopView.tsx:145-146` versus `151-152` · `glossary.md`; `patterns.md` → "Loading, empty, offline"** · The same offline state is tested twice (`offlineNow()` and its inline copy `!online.value || status === 'offline'`) and worded twice: "Sem conexão: as posições ao vivo aparecem…" and "Sem conexão. As previsões ao vivo voltam…". Fix: one predicate, one sentence.
9. **`StopView.tsx:151-152` · `rule/error-next-step`** · The offline message does not say that the planned times below still work. Fix: "Sem conexão: as previsões ao vivo voltam com a internet. Os horários programados continuam abaixo." when planned rows exist.
10. **`StopView.tsx:82`; `common.tsx:102`, `142`, `185` · `conflicts.md` → `conflict/tooltips-on-touch`** · `title` attributes repeat what the `aria-label` already says; touch devices never show them. Fix: remove the duplicates; keep any information that is only in a `title` visible instead.
11. **`StopView.tsx:105` (`LineBadge`), `175` · `rule/translate-no`, `rule/nbsp-units`** · Line numbers and "Carro {prefixo}" have no `translate="no"`, and "Carro" can wrap away from its number. Fix: `translate="no"` on the plate and the fleet number; join with ` `.
12. **`StopView.tsx:63` · `https://vercel.com/design/guidelines` → "Content" ("Don't ship the schema") · needs a fact check** · The subtitle shows "Ponto 204396357", an internal Cittati id. Unless that number is printed on the stop sign, it means nothing to a rider. Fix: confirm what the sign shows; show that code or nothing.
13. **`StopView.tsx:64`, `common.tsx:70-79` · `rule/toggle-name`** · `FavButton` changes its `aria-label` and also sets `aria-pressed`, so it reads "Remover este ponto dos favoritos, pressionado". Fix: constant label "Favoritar este ponto" with `aria-pressed`.
14. **`StopView.tsx:220`; `src/state/time.ts:40-45` · `rule/intl-format`; `conflicts.md` → `conflict/intl-format`** · Planned times use the hand-written `formatClock`. That is allowed by the recorded resolution only with a test against `Intl.DateTimeFormat('pt-BR')`; no such test exists (`src/state/*.test.ts`). Fix: add the test, or format with a cached `Intl` instance.
15. **`index.html:10` · `rule/title-context`** · The document title stays "Baú" on a stop; nothing in `src/` sets `document.title`. Shared links, history and tab switchers do not name the stop. Fix: set the title from the route (app-wide, not only this view).

## Passed

`rule/live-vs-planned` (`Eta` and `Planned`), `rule/trust-visible` (lines 176-178), `rule/icon-button-name` (back, favourite), `rule/semantic-first`, `rule/decorative-hidden` (icons are `aria-hidden`, `src/ui/icons.tsx:18`), `rule/heading-order` (`h2` then `h3`), `rule/status-not-color` (`DirTag` words and icons; confidence bars count plus name), `rule/tabular-nums` (`.eta`, `.planned`, `.badge`), `rule/ellipsis-char` (lines 147, 228), `rule/hit-target` (`.row` 56 px, `.chip` 44 px), `rule/focus-visible` (`.row:focus-visible` and the global ring), `rule/hover-contrast` (hover only under `(hover: hover) and (pointer: fine)`), `rule/touch-action`, `rule/empty-states` (unknown stop, lines 43-49, with a next step), `rule/long-content` for destinations and the view title (`min-width: 0`, `overflow-wrap: anywhere`), `rule/sentence-case`, `rule/no-em-dash`, `rule/no-reflex`.

Not applicable: forms, images, motion (the view adds none), drag, destructive actions (the favourite toggle is covered by `conflict/favourite-undo`).

## For the next phase

Findings 1, 2 and 6 touch how live versus planned evidence reads, the product's first priority; they need the UI engineer's decision before code.
Findings 3, 7 to 11, 13 and 15 are mechanical and fit one pull request after the redesign lands.
Finding 12 needs a fact from the field (what is printed on a stop sign).
