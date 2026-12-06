# Interface quality

Load for any visual change or full review.
Values (sizes, colours, radii) live in `docs/DESIGN.md` and `src/ui/styles/tokens.css`; this file is the judgment that decides how to use them.
For Geist's values as a comparison, see `geist-foundations.md`.

## Hierarchy through typography first

Vercel teaching: establish hierarchy through type before surfaces or colour; one dominant object per reading moment; the squint test (the dominant claim is obvious at a glance) and the text-mask test (with words blurred, the hierarchy still reads).
Source: `docs/vercel/design.md` → "Choose the composition" and "Typography and rhythm".

In Parada: in every list row the dominant object is the answer (the arrival numeral or the planned time), then the line plate, then the destination; meta lines (direction, fleet number, confidence) recede.
Check a changed row by blurring a screenshot: the minutes must still be the heaviest mark.

## Spacing expresses relationships

Vercel teaching: few spacing levels, each at least 1.5 times the one below; a heading sits closer to its own content than to the block above (space above at least twice the space below); an annotation binds to what it qualifies; every gap has one owner.
Source: `docs/vercel/design.md` → "Typography and rhythm" ("Build vertical rhythm from relationships", "Give every gap one owner").

In Parada: use the `--space-*` scale only; `docs/DESIGN.md` → "Space, shape, elevation" already fixes groups at 16 px or more and items within a group at 4 to 8 px.
A one-off margin to fix one transition is a sign the grouping is wrong; fix the owner (`.section-title`, `.list`, `.row`).

## Colour carries meaning, nothing else

Vercel teaching: design in monochrome; use colour only when it adds meaning to state, action or data, and pair it with a non-colour cue; never colour something because it is favourable.
Source: `docs/vercel/design.md` → "Color, surfaces, and boundaries"; `docs/vercel/web-interface-guidelines.md` → "Content & Accessibility" ("Redundant status cues").

In Parada this is already the thesis (`docs/DESIGN.md` → "Thesis"): grey map and chrome, saturated colour only for the rider's line, its direction and live status.
A new colour needs a role in `tokens.css` and a second cue (word, icon, shape); "a direction's hue appears only where that direction appears".

## Earn every surface

Vercel teaching: prefer spacing, alignment and type before borders or boxes; no cards nested in cards; no borders to repair weak hierarchy; no decorative gradients, glows, glass or ornamental shadows.
Source: `docs/vercel/design.md` → "Color, surfaces, and boundaries" and "Reject generated-design reflexes".

In Parada: floating chrome over the map earns its surface and shadow (it must separate from a moving map); content inside the sheet does not need more boxes.
Translucency is already rejected for a measured reason (`docs/DESIGN.md` → "Space, shape, elevation").

## Reject generated-design reflexes

Vercel teaching: a list of defaults that mark generated UI.
Source: `docs/vercel/design.md` → "Reject generated-design reflexes".

The ones a Parada change is likely to reach for:

- Tracked uppercase eyebrows or section labels (Parada: sentence-case section titles, `docs/DESIGN.md` → "Type").
- A badge or pill around ordinary metadata. Parada's tags (`ao vivo`, `programado`, `linha provável`) are the exception because they mark the kind of evidence (`product-judgment.md` → "Honest evidence"); a new tag must do the same.
- Tiny muted prose to make density fit: rewrite or remove instead.
- Icons as decoration or in coloured tiles; Parada's icons each carry meaning (direction, people, star).
- Repeated metric boxes where one sentence or one row would do.
- Pulsing status indicators (also in "Motion and delight": "Never add … decorative pulsing status indicators"). Parada's live dot does not pulse; keep it that way.

When you catch one, rewrite the element so it is no longer needed; do not shrink or mute it (same section).

## Restraint, not sterility

Vercel teaching: restraint is precise hierarchy, excellent type, clear evidence, strong alignment and one deliberate anchor; not merely black, white and empty margins.
Source: `docs/vercel/design.md` → end of "Reject generated-design reflexes"; "Color, surfaces, and boundaries" ("Diagnose quantity separately from intensity").

In Parada the anchor is the plain line plate (`docs/DESIGN.md` → "Thesis"); direction lives in the DirTag and the selector, never on the plate.
If a screen feels busy, remove or combine content; if it feels loud, reduce competing colour, weight and borders.

## Verify across the matrix

Vercel teaching: verify mobile, laptop and ultra-wide; both themes; respect safe areas; inspect the rendered result, not the code.
Source: `docs/vercel/web-interface-guidelines.md` → "Layout"; `docs/vercel/design.md` → "Inspect and revise privately".

In Parada: phone (390 × 844, the `.perf` viewport), a narrow phone, and desktop (≥ 900 px, side panel), each in light and dark; `scripts/design-shots.mjs` captures them.
