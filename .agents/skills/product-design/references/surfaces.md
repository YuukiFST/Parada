# Surfaces

Load the section for the surface you touch.
Layout facts (sizes, snaps, breakpoints) are in `docs/DESIGN.md` → "Layout"; this file is what each surface is for and which teachings bite there.
Rule IDs refer to `rules.md`.

## Map

- **Job:** where is my bus, and is it coming my way.
- **Owner of the look:** `docs/DESIGN.md` → "Map", "Bus marker"; code in `src/map/` (UI engineer).
- **Teachings that bite:** colour only for meaning (`interface-quality.md`); gestures need alternatives (`rule/gesture-alternative`): zoom buttons, "my location" and recentre exist beside pinch and drag; motion is reduced under `prefers-reduced-motion` (`rule/motion-reduced`), including camera eases.
- **Parada fact:** the map draws only what the screen is about (`src/state/interest.ts`): favourite lines on Início, the open line, the lines of the open stop or of the Perto list, the open bus; with nothing chosen, no bus at all (`docs/dados-moveis.md`). Never bring the whole fleet back to fill an empty map.
- **Uncovered:** cartography and marker legibility (`coverage-gaps.md` → `gap/cartography`), and how honestly a projected position is drawn (`gap/live-position-honesty`).

## Bottom sheet and side panel

- **Job:** hold the answer while the map stays visible.
- **Teachings that bite:** `overscroll-behavior: contain` on the scrolling sheet (`rule/overscroll-sheet`); drag is not the only way to change the snap (`rule/gesture-alternative`); safe areas at the bottom (`rule/safe-area`); during a drag no text selection (`rule/drag-clean`); the focused element is never hidden under the sheet or tab bar (`rule/focus-unobscured`).
- **Parada fact:** at the half snap the selection header must already answer the question (`docs/DESIGN.md` → "Layout").

## Home and the tab bar (Início, Buscar, Perto, Favoritos)

- **Job:** get to a line or a stop in one or two taps.
- **Teachings that bite:** tabs are navigation, so the selected tab is in the URL (`rule/url-state`); labels under every icon (`rule/icon-label`); no motion between tabs (`docs/DESIGN.md` → "Motion").
- **Parada fact:** Início opens with a line saying what the map shows: with no favourite line, how to put buses on it (search, Perto, favourites); with favourites, "No mapa: os ônibus das suas linhas favoritas." The "Uso de dados" section holds the "Economia de dados" toggle (`src/ui/views/Home.tsx`).

## Search

- **Job:** find a line by number or a stop by name.
- **Teachings that bite:** input at 16 px or more (`rule/input-16px`); a placeholder that shows an example and ends with `…` (`rule/placeholder`); `type="search"`, `autocomplete="off"`, spellcheck off for codes (`rule/input-attrs`); results resilient to long names (`rule/long-content`); the empty query explains what to type.
- **Parada fact:** riders type line numbers with and without leading zeros and stop names without accents; matching is in `src/state/search.ts`.

## Como chegar (trip list, trip detail, endpoint chooser)

- **Job:** how do I get from here to there by bus, and which bus do I take now.
- **Where:** a view, not a tab (`trip` and `choose` routes); reached from search (place rows), "Ir para" on Início and empty Buscar, a stop ("Como chegar aqui"), Perto, and a long press or right click on the map. Spec: `docs/DESIGN-COMO-CHEGAR.md`; what shipped and its limits: `docs/como-chegar-implementacao.md`.
- **Teachings that bite:** durations are ranges ("32–45 min", "~35 min", `src/state/plan.ts`); each option's trailing answer is `Eta` or `Planned`, never another component; the list order is fixed while open (`useOrder`), values tick; every step is in the URL (`para`, `de`, `opcao`, `caminhada`, `escolher`) but never the rider's location or a saved place's coordinates; the option row is one link (`rule/links-are-links`).
- **Map:** only the ridden slices in their direction colour, board (white, ringed) and alight (ink) stops labelled "Pegue aqui" and "Desça aqui", walking legs dashed when routed and dotted when estimated in `--map-walk`, only the itinerary's buses; the camera fits the trip above the sheet.
- **Parada fact:** the router is in `src/plan` and runs in a lazy chunk (`src/ui/trip/plan.tsx`); walking paths go to a third-party server only after the rider agrees (`WALK_ROUTING.notice`).

## Line view

- **Job:** where are this line's buses, which direction, and when does it run.
- **Teachings that bite:** direction is never colour alone (`rule/status-not-color`; `docs/DESIGN.md` → "Direction colours" gives the second cues); live count and trip time in the header facts line; a long timeline of stops may need `content-visibility` past 50 rows (`rule/long-list`).
- **Owner rule (2026-12-05):** only the selected direction is emphasised; the other direction's route and buses are neutral and small, its buses leave the "Em operação" list, and the plate carries no direction colour (`docs/DESIGN.md` → Map, Thesis).

## Stop view with arrivals

- **Job:** when does the next bus of each line reach this stop.
- **Teachings that bite:** live and planned rows never look alike (`product-judgment.md` → "Honest evidence"); ETA numerals tabular (`rule/tabular-nums`); rows that open another view are links (`rule/links-are-links`); empty arrivals lead to planned times or a next step (`rule/no-dead-end`).
- **First audit:** `docs/vercel/primeira-auditoria.md`.
- **With a destination (`?ponto=…&para=…`):** the destination bar and a first section answering "does this stop take me there?" (direct lines with "Desça em <ponto>"), else "Como chegar daqui" and "Como chegar de onde estou"; without one, the arrivals come first and a quiet "Como chegar aqui" button follows the timetable.

## Vehicle view

- **Job:** follow one bus; know how old its position is and whether it has a prediction.
- **Teachings that bite:** the age of the position in words ("sem sinal há …"); every "sem previsão" message says why (no line reported, trajeto not in the network, off route); "Seguir no mapa" is a toggle with a stable name (`rule/toggle-name`).

## Favourites

- **Job:** one tap to my usual stop or line.
- **Teachings that bite:** removing a favourite is the only destructive action in the product; the guidelines ask for confirmation or undo (`rule/destructive-undo`; resolution in `conflicts.md` → `conflict/favourite-undo`).
- **Parada fact:** favourites are stored in the browser (`src/state/favorites.ts`); their format follows `client-localstorage-schema` in the vendored `react-best-practices`.

## Status chip and freshness

- **Job:** can I trust what I see right now.
- **Teachings that bite:** state in words, not only the dot (`rule/status-not-color`); polite announcement of changes (`rule/aria-live`); no pulsing (`interface-quality.md`).
- **Parada fact:** the chip shows "Ao vivo", "Conectando…", "Reconectando…", "Sem conexão", "Em pausa" or "Atrasado" (`src/ui/App.tsx`); with nothing to show it says "Nenhuma linha no mapa" and no age, since no request is made.

## Offline

- **Job:** still answer what can be answered without a connection.
- **Teachings that bite:** no dead ends (`rule/no-dead-end`); the message says what still works and what returns when the connection does.
- **Parada fact:** the service worker keeps the app, the network data and map tiles; it never caches the live feed (`docs/publicacao.md`). Copy must not suggest positions are available offline.
