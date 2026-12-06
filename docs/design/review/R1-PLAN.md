# Round 1 fix plan (shared by the three fix agents)

Twelve read-only reviewers wrote `docs/design/review/r1-*.md`.
Three agents apply the rows in parallel, each owning a set of files.
This file settles precedence, the owner's decisions and the ownership split.

## Precedence (owner's order)

1. What the engine reports: a UI change never makes a position, direction or ETA look more certain than `VehicleView` says.
2. The owner's explicit requests (below).
3. Vercel: `r1-vercel.md`, including its "Geist adoption" section, and the rules in `.agents/skills/web-design-guidelines/` and `.agents/skills/product-design/`. Where another report disagrees with Vercel on a value (radius, type scale, weights, spacing, hover direction, Mono usage), Vercel's value wins.
4. The other eleven reports.
5. `docs/DESIGN.md`. Update it in the same change wherever a decision here replaces what it says.

The "Conflicts" list in `r1-vercel.md` is settled as written there: keep `overscroll-behavior: none`, sentence case, the theme switch, Noto glyphs on the map.

## Owner decisions

- The marker must read as a city bus seen from above, never a car, arrow or pin.
- IDA and VOLTA have distinct colours on route lines, buses, selector, stops and labels: IDA blue, VOLTA orange (`--dir-*` tokens stay).
- A bus must never be shown on the wrong direction, off its route when it is on it, or far from where it is. The UI states uncertainty honestly using `VehicleView.displayState` (`on-route`, `uncertain`, `off-route`, `unassigned`, `stale`) and `offsetM` in `src/core/types.ts`. Both fields are optional: code handles their absence by falling back to today's `stale` / `match === null` logic.
- Geist is adopted (SIL OFL 1.1): self-hosted variable woff2, Latin subset, files under `public/fonts/` with the licence text beside them. Fetch the files from the `geist` npm tarball (`npm pack geist` in a temp folder) and copy only the two variable woff2 files; add no dependency to `package.json`.
- No new runtime dependency. No Vercel logo, wordmark or brand asset.

## Planner rulings where reports disagree

- **Home map colour** (`r1-vercel` HIGH 2 versus colour-on-every-bus): with no line selected, buses with a line draw in ink (`unico` key) with their line number label; direction hues appear only once a line, stop or bus is selected, on that selection's buses. Buses without a line stay grey.
- **Direction is never colour alone** (`r1-colors` HIGH 1): IDA and VOLTA sprites also differ by a shape cue that survives greyscale at the smallest drawn size. Prove it with a greyscale crop at zoom 10, 13 and 16 in both themes; if the roof-hatch variant from `r1-colors` is not distinguishable in that crop, use a stronger cue (for example a lengthwise roof stripe on VOLTA) and keep iterating until it is.
- **Stale and uncertain on the map** (`r1-colors` HIGH 3): no opacity fade. `stale` draws the bus hollow (surface fill, direction-coloured outline). `uncertain` and no-heading draw the non-directional token from `r1-polish` row 3 (same glass both ends, no elongated north-pointing body). `off-route` draws at the reported position with the bus sprite plus a dashed ring, and its row says how far ("a 240 m do trajeto") from `offsetM`.
- **Bus proportions**: `r1-polish` row 1 (12 x 42 body, no mirrors, flat windscreen band, roof hatches, size stops +10 %, small variant below zoom 12).
- **Radius**: Geist targets from `r1-vercel` (controls 6, surfaces and floating chrome 12, sheet and side panel 16), then concentric inner radii computed from those (`r1-polish` row 9's method, Vercel's outer values).
- **Type**: Geist roles from `r1-vercel`, expressed in `rem` (`r1-typography` MEDIUM 1), weights 400/500/600 only.
- **Tab bar**: `r1-polish` row 2 construction (scroll area ends above the bar; no spread-shadow strip), combined with safe-area insets from `r1-mobile` and `scroll-padding` from `r1-accessibility` HIGH 4.
- **Sheet release**: the rAF spring from `r1-gesture` (duration 0.5, bounce 0.2), drag release only; tap and keyboard keep the CSS transition; reduced motion snaps.
- **Rows as links**: `r1-vercel` MEDIUM 2 (`<a href>` with modified-click passthrough) for every navigation row and tab.

## Ownership (edit only your files; read anything)

| Agent | Owns | Reports to apply |
| --- | --- | --- |
| MAP | `src/map/**`, map evidence under `docs/design/r1/map/` | every row whose Location is under `src/map/` in all twelve reports, plus the map rulings above |
| SHELL | `src/ui/App.tsx`, `src/ui/Panel.tsx`, `src/state/layout.ts`, `src/state/router.ts`, `src/state/search.ts`, `index.html`, `vite.config.ts` manifest block, and in `src/ui/styles/app.css` only the rule blocks for `.sheet*`, `.grabber`, `.panel*`, `.nav*`, `.map-controls`, `.ctrl*`, `.chip-status`, `.notice*`, `.skip`, `.sr-only`, `.maplibregl-*` | every row located in those files or blocks: gesture, mobile, focus and route handling, links for tabs, titles, landmarks, skip link, URL state, vehicle search result kind (data side), notices order, live region, attribution control |
| SYSTEM | `src/ui/styles/tokens.css`, the rest of `src/ui/styles/app.css`, `src/ui/common.tsx`, `src/ui/icons.tsx`, `src/ui/views/**`, `src/state/format.ts`, `src/state/time.ts`, `public/fonts/**`, `docs/DESIGN.md` | Geist adoption, type, colour tokens, radii tokens, spacing, icons, rows, badges, every writing row, every worst-case row, ARIA on shared components, views' use of `displayState` and `offsetM`, rendering of the vehicle search result |

A row that spans two owners: each owner applies its half and names the other half in its report.
A needed change in a file you do not own: write it in your report under "For another owner" with the exact diff; do not make it.
`src/engine/**`, `src/realtime/**`, `src/core/**` and `functions/**` belong to the precision phase running in parallel: read only.
Edit with targeted replacements, never by rewriting a whole shared file: two other agents are editing `app.css` at the same time.

## Verification each agent owes

- `pnpm check` and `pnpm test` pass for your files. A failure located in `src/engine`, `src/realtime` or another owner's file is reported with its first error line, not fixed.
- Evidence from the running app at `http://127.0.0.1:5180/?fake=1` (already running with hot reload; start no server, stop no server): screenshots at 390x844, 320 wide and 1280x800, both themes, of every screen you changed, saved under `docs/design/r1/<agent>/`.
- A final integration pass (not yours) runs `pnpm build`, `pnpm e2e` and `pnpm perf --check`. Update any e2e selector or text your change breaks, inside `e2e/`, and say which.

## Report (final reply and `docs/design/review/r1-applied-<agent>.md`)

One line per review row you own: report file, row location, `applied` with the file touched, or `rejected` with the reason, or `follow-up` with what blocks it.
Then: "For another owner" diffs, gates run with their real result, what you did not verify.
