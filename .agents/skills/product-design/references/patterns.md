# Patterns

Interaction patterns Parada repeats across surfaces.
Load when building or changing one of them; reuse the existing component before writing a new one.

## Row that opens another view

- **Pattern:** a full-width row (`.row`, 56 px tall) with the line plate first, the destination and a meta line in the middle, the answer (minutes or time) at the trailing edge.
- **Teaching:** navigation uses `<a href>` so long-press, open in new tab and copy link work; actions use `<button>` (`docs/vercel/web-interface-guidelines.md` → "State & Navigation": "Links use `<a>`/`<Link>` for navigation").
- **Parada today:** rows are `<button>` elements calling `navigate()` (`src/state/router.ts`), which already writes the route into the URL. The fix keeps the handler and adds the `href` the route already produces (`rule/links-are-links`).

## Live answer versus planned answer

- **Pattern:** live = bold tabular numeral, or from 3 min a measured range ("6 a 9 min"), with unit and confidence bars (`Eta`); planned = clock time in a dashed outline with "programado" (`Planned`); inferred = "~" prefix plus "linha provável".
- **Teaching:** redundant status cues (`web-interface-guidelines.md` → "Content & Accessibility"); honest evidence (`product-judgment.md`).
- **Rule:** a new place that shows an arrival uses `Eta` or `Planned`, never a bare number.

## Loading, empty, offline: one slot, three messages

- **Pattern:** the slot where a list will appear shows exactly one of: loading ("Buscando ônibus…"), empty with a reason and a next step, offline with what still works.
- **Teaching:** no dead ends; loading states end with `…`; announce state changes politely (`web-interface-guidelines.md` → "Content & Accessibility", "Feedback").
- **Rule:** one predicate per view decides offline (`offlineNow()` in `src/state/app.ts`), so two messages in one view cannot disagree.

## Toggle buttons (favourite, follow on map)

- **Pattern:** an icon or text button with `aria-pressed`.
- **Teaching:** follow the WAI-ARIA Authoring Practices pattern (`web-interface-guidelines.md` → "Interactions" → "Keyboard": "Full keyboard support per WAI-ARIA APG"). For a toggle button, the APG pattern keeps the label constant and lets `aria-pressed` carry the state.
- **Parada today:** `FavButton` (`src/ui/common.tsx`) changes its `aria-label` and sets `aria-pressed`, so a screen reader hears "Remover … dos favoritos, pressionado". Pick one: a constant label with `aria-pressed`, or a changing label without it (`rule/toggle-name`).

## Sheet gestures

- **Pattern:** drag the grabber to peek, half or full; the snap follows projected velocity.
- **Teaching:** every drag has a tap and keyboard alternative; disable text selection during drag; `overscroll-behavior: contain` inside (`web-interface-guidelines.md` → "Touch & Drag").
- **Rule:** the grabber is focusable and changes snap with a key or a tap (`rule/gesture-alternative`); verify in `e2e/specs/keyboard.spec.ts` when touched.

## Selection shared between map and panel

- **Pattern:** selecting a line, stop or bus in the panel frames it on the map; tapping it on the map opens it in the panel; the URL holds the selection.
- **Teaching:** URL reflects state; Back/Forward restores it (`web-interface-guidelines.md` → "State & Navigation").
- **Parada fact:** map camera position and sheet snap are not in the URL on purpose (`conflicts.md` → `conflict/url-state-scope`).
