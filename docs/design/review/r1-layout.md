# Round 1: layout review

| Severity | Location | Before | After | Why |
| --- | --- | --- | --- | --- |
| HIGH | src/ui/App.tsx:170-171; src/state/layout.ts:9 | In the offline (and stale feed) state, `<Notices />` renders above `<SearchField />`. With the sheet at peek (`PEEK_PX = 160`), the 3-line warning fills the peek and the search field is cut in half by the tab bar, at 390 (`real-phone-light-7-offline.png`) and at 320 (`real-narrow-light-7-offline.png`). | Render the field first and the notice under it: `{showSearch && <SearchField />}` then `<Notices />`. The status chip already says "Sem conexão" above the sheet, so the notice still has a cue at peek. | Plan for growth and clipping: never park a critical action where the layout clips it. The view's primary control is clipped at 320 and at 390, which is an escalation trigger (content or a control clipped at 320px). |
| MEDIUM | src/ui/styles/app.css:507-518; src/ui/views/LineView.tsx:85-88 | `.facts-line { display: inline-flex; align-items: center }` holds the dot and one long text node. When the text wraps, the dot is centred against the whole block and sits alone at its leading edge, away from "6 ônibus ao vivo" (`real-desktop-light-3-line.png`: 2 lines; `real-narrow-light-3-line.png`: 3 lines, dot on line 2). This is weak point 4. | `.facts-line { display: inline; }` and `.live-dot { display: inline-block; margin-inline-end: 6px; vertical-align: 0.1em; }`, so the dot flows with the first word and wraps with it. | Group with space: the live dot belongs to the count it qualifies. Centred against a wrapped block, it reads as a separate item on a separate line, and it breaks the order of the header. |
| LOW | src/ui/views/LineView.tsx:192-199; src/ui/styles/app.css:594-599 | `.meta` is a wrapping flex row whose children are `<DirTag>` and one text node ("para Centro · posição agora"). When the pair does not fit, the whole text node drops to the next line and leaves "Volta" alone on its own line. Rows of the same list then take 2 and 3 lines (`fake-phone-light-3-line.png`, Carro 10107 vs Carro 10100). | Put the tag and the text in one inline span so they wrap as prose: `<span>{tj && <DirTag sentido={sentido} />} {where} · …</span>`, with `.meta .dir-tag { margin-inline-end: 6px; }`. | Plan for growth: let rows wrap at a word, not drop a whole chunk. Today the same fact pattern breaks in a different place in each row. |
| LOW | src/ui/styles/app.css:574-581, 602-607; src/ui/common.tsx:236; src/ui/views/Home.tsx:82, 124, 177; src/ui/views/StopView.tsx:170, 208 | The row's leading slot has no fixed width: `.row-icon` is 32px, `.badge` has `min-width: 44px` and grows with its content ("609B"). The text column starts at a different x in each row: in search results, the line row text starts 12px to the right of the stop rows (`fake-narrow-light-2-search.png`), and in a stop view the "609B" row starts further right than the "605" row (`real-phone-light-5-stop.png`, `real-desktop-dark-5-stop.png`). | Give the leading slot one width in list rows: `.row > .badge { min-width: 52px; }` and `.row-icon { width: 52px; }`, keeping `.bus-chip` at its own size with `.bus-chip { width: 32px; margin-inline-end: 20px; }`. | Align to shared edges: in a scanned list, the names should share one leading edge. Today a long line number pushes its row's text off that edge. |

Not verified: 200% zoom (no zoomed capture, and the preview was not opened); the RTL mirror (the app ships pt-BR only, so the physical `left`/`right`/`text-align: left` at app.css:94-95, 113-115, 240, 296-297, 361, 557, 700, 741 and 981 have no failure to show); the loading and network-error states of the panel, which were not captured; long upstream strings beyond the captured data (worst case is another domain's). The stop view at 320 (`real-narrow-light-5-stop.png`) shows the sheet scrolled past its header, so the header at 320 for a stop was not seen. Weak point 1: the box-shadow strip leaves no clip or overlap in any capture, so it is not a layout finding. Weak point 3: the selected direction drawing on top is a deliberate stacking choice (`src/map/layers.ts:106-107`), so it is left to the map and colour domains.

App shell and floating chrome: src/ui/App.tsx:170-171
Status chip: clean
Theme switch: clean
Map controls (zoom, locate, recentre): clean
Tab bar / segmented navigation: clean
Panel (bottom sheet / side panel): src/state/layout.ts:9
Search field and results: src/ui/App.tsx:170-171; src/ui/styles/app.css:574-581
Home (favourites, nearby stops): src/ui/styles/app.css:574-581
Line header and plate: src/ui/styles/app.css:507-518
Direction selector: clean
Vehicles in operation list: src/ui/views/LineView.tsx:192-199
Stop list with ETAs and scheduled times: clean
Stop view (arrivals): src/ui/styles/app.css:574-581
Vehicle view: clean
Shared rows, badges, empty/error/loading states: src/ui/styles/app.css:574-581, 594-599
Bus marker and map layers: clean
Base map restyle and route/stop drawing: clean
