# Rules checklist

Run this against a diff that touches `src/ui`, `src/map`, `index.html`, `public/manifest*` or user-facing strings.
For each rule, read the changed lines and answer pass, fail (with `file:line`) or not applicable.
Then run the full vendored set in `.agents/skills/web-design-guidelines/references/command.md`, which covers rules not repeated here.

Every rule has a stable ID (never renamed or reused), the check, why it matters to a Parada rider, and its source.
Source abbreviations:

- **WIG** = `docs/vercel/web-interface-guidelines.md` (MIT, verbatim), section after the arrow.
- **CMD** = `.agents/skills/web-design-guidelines/references/command.md` (the review command, verbatim), section after the arrow.
- **VDM** = `docs/vercel/design.md` (verbatim), section after the arrow.
- **WG** = `docs/vercel/writing-guidelines-command.md` (MIT, verbatim), section after the arrow.
- **DESIGN** = `docs/DESIGN.md` (Parada's own spec), section after the arrow.

## Honest evidence (Parada-specific, highest priority)

- **rule/live-vs-planned** · A live arrival renders through `Eta`, a timetable time through `Planned`; no other component shows an arrival. · A rider who mistakes a timetable for a live bus waits for a bus that may not exist. · `product-judgment.md` → "Honest evidence"; DESIGN → "Type" (`--text-eta`).
- **rule/trust-visible** · Every live arrival shows its confidence (bars and, when approximate, "~") and the reason when lowered ("posição antiga", "linha provável"). · The source lags 30 to 60 s and half the fleet has no line. · `product-judgment.md` → "Honest evidence"; VDM → "Frame the audience's job" ("Never invent … certainty").
- **rule/live-label-true** · A label or tag that says "ao vivo" appears only where live data is shown at that moment. · A live tag over an offline or empty list claims evidence that is not there. · VDM → "Color, surfaces, and boundaries" ("Use color only when it adds significant meaning to state"); WIG → "Content & Accessibility" ("Redundant status cues").

## Accessibility

- **rule/icon-button-name** · Every button whose visible content is only an icon has an `aria-label` naming action and object. · Screen-reader riders. · CMD → "Accessibility" ("Icon-only buttons need `aria-label`"); WIG → "Content & Accessibility".
- **rule/semantic-first** · Actions are `<button>`, navigation is `<a href>`; no click handlers on `<div>` or `<span>`. · Keyboard and assistive tech get behaviour for free. · CMD → "Accessibility" ("`<button>` for actions, `<a>`/`<Link>` for navigation"); WIG → "Content & Accessibility" ("Prefer native semantics").
- **rule/links-are-links** · An element that changes the view (opens a line, stop or bus) is an `<a>` with the route's `href`. · Long-press to share or open a stop in a new tab works. · WIG → "State & Navigation" ("Links use `<a>`/`<Link>` for navigation").
- **rule/decorative-hidden** · Decorative icons and glyphs carry `aria-hidden="true"`; meaningful ones carry a name. · Screen readers do not read "seta" before every row. · CMD → "Accessibility" ("Decorative icons need `aria-hidden="true"`").
- **rule/icon-label** · An icon that carries meaning (tab, direction, map control) has a visible text label, or at least an accessible name when space forbids one. · Riders do not have to learn an icon vocabulary. · WIG → "Content & Accessibility" ("Redundant status cues (not color-only); icons have text labels").
- **rule/heading-order** · Headings descend without skipping (view title `h2`, sections `h3`). · Screen-reader navigation by heading. · CMD → "Accessibility" ("Headings hierarchical"); WIG → "Content & Accessibility".
- **rule/aria-live** · A change of state the rider did not trigger (feed lost, list loaded, bus no longer followed) is announced through a polite live region; ticking numbers are not. · Blind riders learn the feed dropped. · CMD → "Accessibility" ("Async updates … need `aria-live="polite"`"); WIG → "Feedback".
- **rule/toggle-name** · A toggle button either keeps a constant label with `aria-pressed`, or changes its label without `aria-pressed`, never both. · Otherwise it announces "Remover dos favoritos, pressionado". · WIG → "Interactions" → "Keyboard" ("Full keyboard support per WAI-ARIA APG"); APG "Button" pattern.
- **rule/status-not-color** · Every colour that carries meaning (direction, live, warning, offline, confidence) has a second cue: a word, an icon or a shape. · Colour-vision deficiency and sunlight glare. · WIG → "Content & Accessibility" ("Redundant status cues (not color-only)"); DESIGN → "Direction colours".
- **rule/contrast** · New colour pairs are measured and recorded in DESIGN (WCAG 2 ratio, and APCA Lc when available). · Riders read in direct sun. · WIG → "Design" ("Meet contrast—prefer APCA over WCAG 2"); VDM → "Accessibility and responsive behavior" ("Meet WCAG AA"); resolution in `conflicts.md` → `conflict/contrast-metric`.

## Focus and keyboard

- **rule/focus-visible** · Every interactive element shows a focus ring on `:focus-visible`; no `outline: none` without a replacement. · Keyboard and switch users. · CMD → "Focus States"; WIG → "Interactions" → "Keyboard".
- **rule/focus-unobscured** · The focused element is never under the sheet, the tab bar or floating controls. · Keyboard users lose their place. · CMD → "Focus States" ("Sticky headers/footers/overlays must not cover the focused element").
- **rule/gesture-alternative** · Every drag, swipe or pinch has a tap and keyboard alternative (sheet snap, map zoom, recentre). · One-handed and keyboard riders. · WIG → "Touch & Drag" ("Drag/swipe/pinch/path gestures have a tap/click and keyboard alternative").

## Touch and input

- **rule/hit-target** · Interactive targets are at least 44 × 44 px on touch (Parada's `--hit`), primary controls 48 px (`--control`). · Thumbs, moving buses. · WIG → "Interactions" → "Targets & Input" ("Hit target ≥24px (mobile ≥44px)"); DESIGN → "Space, shape, elevation".
- **rule/zoom-allowed** · The viewport meta never sets `user-scalable=no` or `maximum-scale=1`. · Low-vision riders zoom the panel. · WIG → "Interactions" → "Targets & Input" ("NEVER: Disable browser zoom").
- **rule/input-16px** · Text inputs are at least 16 px. · iOS zooms the page on focus otherwise. · WIG → "Interactions" → "Targets & Input" ("Mobile `<input>` font-size ≥16px").
- **rule/touch-action** · Buttons and controls set `touch-action: manipulation`. · No double-tap zoom delay. · WIG → "Interactions" → "Targets & Input".
- **rule/input-attrs** · Search inputs have `type="search"`, a `name`, `autocomplete="off"` and `spellcheck={false}` when they take codes. · Password managers and autocorrect stay out of line numbers. · CMD → "Forms" ("Inputs need `autocomplete` and meaningful `name`", "Disable spellcheck on … codes", "`autocomplete="off"` on non-auth fields").
- **rule/placeholder** · Placeholders show an example and end with `…`. · The rider learns the expected input. · CMD → "Forms" ("Placeholders end with `…` and show example pattern").
- **rule/overscroll-sheet** · The sheet's scroll container sets `overscroll-behavior: contain`. · Scrolling the list never drags the page or map. · CMD → "Touch & Interaction"; WIG → "Touch & Drag".
- **rule/drag-clean** · While the sheet is dragged, text selection is off. · No accidental selection mid-gesture. · WIG → "Touch & Drag" ("During drag, disable text selection").
- **rule/destructive-undo** · Removing a favourite offers undo or confirmation. · A mistaken tap should not lose a saved stop. · WIG → "Feedback" ("Confirm destructive actions or provide Undo window"); resolution in `conflicts.md` → `conflict/favourite-undo`.

## Motion

- **rule/motion-reduced** · Every transition, animation and map camera ease has a reduced-motion path. · Vestibular disorders. · WIG → "Animation" ("Honor `prefers-reduced-motion`"); DESIGN → "Motion".
- **rule/motion-compositor** · Transitions animate `transform` or `opacity` only, listed explicitly; no `transition: all`. · The frame budget belongs to the map. · WIG → "Animation" ("Animate compositor-friendly props", "NEVER: `transition: all`").
- **rule/motion-purpose** · New motion explains a change of state or place; nothing pulses or loops for decoration. · Stillness keeps attention on the answer. · WIG → "Animation" ("Animate only to clarify cause/effect"); VDM → "Motion and delight".

## Content and typography

- **rule/tabular-nums** · Changing numbers (minutes, times, counts, ages, speed) use `font-variant-numeric: tabular-nums`. · Numerals do not jitter as they tick. · WIG → "Content & Accessibility" ("`tabular-nums` for number comparisons").
- **rule/ellipsis-char** · Strings use `…`, not `...`; loading strings end with `…`. · Typographic consistency. · CMD → "Typography" ("`…` not `...`", "Loading states end with `…`").
- **rule/nbsp-units** · A number and its unit are joined by a non-breaking space ("12 min"). · A unit never wraps away from its number on a narrow phone. · WIG → "Content & Accessibility" ("Non-breaking spaces").
- **rule/translate-no** · Line numbers, fleet numbers and stop codes carry `translate="no"`. · Browser translation garbles "A07" or "Carro 1116". · WIG → "Content & Accessibility" ("`translate="no"` on … identifiers").
- **rule/intl-format** · Dates, times and numbers come from `Intl.*` with `pt-BR` or a helper proven to match it. · Locale correctness. · CMD → "Locale & i18n"; resolution in `conflicts.md` → `conflict/intl-format`.
- **rule/long-content** · Text containers handle the longest real value (87-character stop names) by wrapping or clamping; flex children that hold text have `min-width: 0`. · No overflow on a 360 px phone. · WIG → "Content Handling".
- **rule/no-dead-end** · Every empty, error and offline message gives a next step or says what still works. · The rider is never left without an action. · WIG → "Content & Accessibility" ("No dead ends; always offer next step/recovery").
- **rule/empty-states** · Empty strings and arrays render a designed state, never a blank region or a broken row. · Late-night stops have no service. · WIG → "Content Handling" ("Handle empty states").
- **rule/sentence-case** · Headings, buttons and tabs are sentence case; no tracked uppercase labels. · Native pt-BR style. · WG → "Headings"; VDM → "Typography and rhythm" ("Write sentence-case headings"); DESIGN → "Type".
- **rule/no-em-dash** · No em dash as punctuation in user-facing sentences (the "—" no-value glyph is allowed). · Consistency with the copy rules. · WG → "Punctuation & typography"; VDM → "Reject generated-design reflexes".
- **rule/error-next-step** · Error copy states what happened and what to do. · Riders recover without guessing. · CMD → "Content & Copy" ("Error messages include fix/next step").
- **rule/numerals** · Counts use numerals ("3 ônibus"). · Scannability. · CMD → "Content & Copy" ("Numerals for counts").

## Layout and theming

- **rule/safe-area** · Anything fixed to a screen edge adds `env(safe-area-inset-*)`. · Notches and home indicators. · WIG → "Layout" ("Respect safe areas").
- **rule/no-layout-reads** · No `getBoundingClientRect`, `offsetHeight` or `scrollTop` reads during render; reads and writes are batched. · Layout thrash costs frames the map needs. · CMD → "Performance" ("No layout reads in render"; "Batch DOM reads/writes").
- **rule/long-list** · A list that can exceed 50 rows is virtualised or uses `content-visibility: auto`. · Line timelines and search results on slow phones. · WIG → "Performance" ("Virtualize large lists (>50 items)"); conflict noted in `conflicts.md` → `conflict/virtualization`.
- **rule/nested-radii** · A child's radius is at most its parent's and concentric with it. · Visual coherence. · WIG → "Design" ("Nested radii: child ≤ parent; concentric"); DESIGN → "Space, shape, elevation".
- **rule/hover-contrast** · Hover, active and focus states have more contrast than rest; hover styles live under `(hover: hover) and (pointer: fine)`. · Touch does not get stuck hovers. · WIG → "Design" ("Increase contrast on `:hover`/`:active`/`:focus`"); DESIGN → "Motion".
- **rule/color-scheme** · Dark theme sets `color-scheme: dark` and `<meta name="theme-color">` follows the active background. · Native controls and the browser bar match. · WIG → "Dark Mode & Theming".
- **rule/title-context** · `document.title` names the current line, stop or bus. · Tabs, history and shared links read correctly. · WIG → "Content & Accessibility" ("`<title>` matches current context").
- **rule/url-state** · A state the rider would share or return to (selected line, stop, bus, direction, tab) is in the URL. · Shared links and Back work. · WIG → "State & Navigation" ("URL reflects state"); scope in `conflicts.md` → `conflict/url-state-scope`.

## Restraint

- **rule/no-reflex** · The diff adds none of: uppercase eyebrows, decorative gradients or glows, glass, nested cards, a pill around ordinary metadata, decorative icons in tiles, pulsing indicators. · Every mark on the panel should carry information. · VDM → "Reject generated-design reflexes".
- **rule/token-only** · Sizes, colours, radii, durations and shadows come from `tokens.css` roles; no raw values in components. · One change in one place re-themes panel and map. · DESIGN → opening lines ("Every value below is a token"); VDM → "Typography and rhythm" ("Do not create arbitrary font sizes").
