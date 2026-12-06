# How T3 Code's chat glass is built, and what it would give Parada's glass style

Date: 2026-12-05.
Status: research only.
No Parada source file was changed; this file is the only one written.

## Source

- Repository: `https://github.com/pingdotgg/t3code`, shallow clone, commit `678a906edc4dffa27ba40d05a512410366dd550f` (committed 2026-12-05).
- Licence: MIT, "Copyright (c) 2026 T3 Tools Inc." (`LICENSE`).
  `TRADEMARK.md` adds that the MIT licence covers source code only, not the T3 names, logos or "visual trade dress".
- Tailwind CSS 4.3.3 (`pnpm-workspace.yaml:87`, catalog for `apps/web/package.json:114`).
- All paths below are relative to `apps/web/src/` in that clone.
- The clone was read as reference data; nothing in it was run.

## Findings: where the glass lives

T3 Code's glass is one shared recipe, driven by three variables, applied to a small set of floating surfaces.
There is no noise texture, no gradient border, no `mix-blend-mode`, no displacement or refraction, and no animated light anywhere in it.

### The three variables

`index.css:127-129` (light) and `index.css:159-160` (dark):

```css
:root {
  --glass-blur: 12px;
  --glass-opacity: 80%;
  --glass-saturation: 1.14;
}
/* dark */
  --glass-blur: 16px;
  --glass-saturation: 1.08;
```

Opacity stays 80% in both themes; dark blurs more and saturates less.

### The surfaces that carry it

| Surface | Where | Fill (resolved) | Edge | Shadow |
| --- | --- | --- | --- | --- |
| Chat composer (the input card) | `components/chat/ComposerSurface.tsx:16-22`, `:33-34`, `:41` | light `--card` = white at 80%; dark `--surface-raised` ≈ `rgb(17 17 17)` at 80% | `::after` 1 px border, light `rgb(0 0 0 / 8%)`, dark `color-mix(white 5%, transparent)`; dark adds an inset 1 px top line `rgb(255 255 255 / 3%)` | light `0 1px 2px rgb(0 0 0 / 5%)` (`index.css:208`); dark none (`dark:shadow-none`, `:41`) |
| Composer context strip (row under the card) | `ComposerSurface.tsx:65-71`, utility `surface-glass` `index.css:399-407` | page colour (`--background`, light `oklch(99.2% 0 0)` ≈ `#fcfcfc`, dark `#000`) at 80% | none | none |
| Banner attached above the composer | `components/chat/ComposerBanner.tsx:13-20`, `:61-68` | composer fill at 80% plus a status tint at 8% (error, warning) | tinted outline 28-32% of the status colour | dark: a 10 px shade gradient at the seam (`index.css:216-232`) |
| Menus, selects, combobox, tooltips, toasts, popovers, thread details card | utility `dropdown-glass` `index.css:497-515`; used in `components/ui/menu.tsx:68`, `select.tsx:155`, `combobox.tsx:175`, `toast.tsx:636`, `popover.tsx:108`, `chat/ThreadDetailsCard.tsx:120` | `--popover` (white / ≈ `rgb(17 17 17)`) mixed to an effective alpha of about 84% (18% solid over an 80% mix) | 1 px border, foreground at 10% | per component, e.g. `0 16px 40px -18px rgb(0 0 0 / 55%)` light, `0 18px 44px -18px rgb(0 0 0 / 80%)` dark |
| Dialogs, sign-in card, theme editor | utility `dialog-glass` `index.css:460-485` | page colour at 80% | foreground 10% (light), white 8% (dark) | light `0 24px 64px -24px rgb(0 0 0 / 65%)`; dark `inset 0 1px rgb(255 255 255 / 4%), 0 24px 72px -20px rgb(0 0 0 / 90%)` |
| Glass button variant | `components/ui/button.tsx:63-64` | `surface-glass` | `border-border/60`, full `border-border` on hover or press | `shadow-sm` |

The chat header is not glass.
The timeline fades out under it with a mask instead: `topbar-scroll-fade`, `index.css:517-553`, applied to the timeline scroller at `components/chat/MessagesTimeline.tsx:1500`.
The mask is a 1.5 rem gradient from transparent to black at the top of the scroll area (`--workspace-titlebar-scroll-fade-height`, `index.css:143`), with the scrollbar lane kept opaque.

### The composer, declaration by declaration

The composer is the surface the owner most likely noticed: it floats over the message timeline, which scrolls under it.
`components/ChatView.tsx:4036-4038` places the composer overlay `absolute inset-x-0 bottom-0 z-20` over the timeline, so messages, code blocks and images pass behind it.

`ComposerSurface.tsx:21`, the glass body, is a pseudo-element under the content:

```
before:absolute before:inset-0 before:z-0 before:rounded-2xl
before:bg-(--chat-composer-glass-surface)/(--glass-opacity)
before:backdrop-blur-(--glass-blur)
before:backdrop-saturate-(--glass-saturation)
```

Resolved by Tailwind 4 (the compiled output was not built in this clone; the mapping is Tailwind 4's documented one):

```css
.shell::before {
  position: absolute;
  inset: 0;
  z-index: 0;
  border-radius: 1rem;                      /* rounded-2xl = --radius (0.5rem) + 8px */
  background-color: color-mix(in oklab, var(--card) 80%, transparent);
  backdrop-filter: blur(12px) saturate(1.14);   /* dark: blur(16px) saturate(1.08) */
}
```

`ComposerSurface.tsx:22`, the fallback: without `backdrop-filter` support the same pseudo-element gets the opaque card colour.

`ComposerSurface.tsx:33-34`, the edge, a second pseudo-element above the content:

```
after:absolute after:inset-0 after:rounded-[inherit]
after:border after:border-(--chat-composer-contrast-outline)
dark:after:inset-shadow-2xs dark:after:inset-shadow-(color:--chat-composer-highlight)
```

Resolved: a 1 px border of `rgb(0 0 0 / 8%)` in light and `color-mix(in srgb, white 5%, transparent)` in dark, plus in dark `box-shadow: inset 0 1px rgb(255 255 255 / 3%)`.
`--chat-composer-contrast-outline` mixes that outline toward the foreground by `--appearance-contrast-border-boost`, which is `0%` by default (`index.css:102`) and only rises when the user raises contrast in Settings.

`ComposerSurface.tsx:41`, the host: `rounded-2xl shadow-composer` in light, `dark:shadow-none`.

Theme overrides (`ComposerSurface.tsx:18-20`, `ComposerBanner.tsx:21-22`) swap the fill and outline for user-picked colour themes; they change values, not the recipe.

### Theme values used above

Light (`index.css:1171-1186`): `--background: oklch(99.2% 0 0)`, `--card: white`, `--popover: white`, `--foreground: zinc-900`.
Dark (`index.css:1245-1255`): `--background: #000`; `--card`, `--popover` and `--surface-raised` all `color-mix(in srgb, neutral-950 97%, white)`, about `rgb(17 17 17)`.
In dark, an 80% `rgb(17 17 17)` fill over a pure black canvas renders as about `rgb(14 14 14)`: at rest the glass is visually the same as an opaque card.
In light, an 80% white fill over a `#fcfcfc` canvas renders as about `#fefefe`: at rest it is the same as an opaque white card.

### Accessibility fallbacks in T3 Code

Only one: `@supports not (backdrop-filter)` turns every glass surface opaque (`index.css:404-406`, `:436-438`, `:482-484`, `:512-514`; `ComposerSurface.tsx:22`, `:59`).
There is no `prefers-reduced-transparency`, `prefers-contrast` or forced-colours branch for the glass (the forced-colours rules at `index.css:613`, `:686`, `:699`, `:1118` concern motion and other components).
Parada already requires more than T3 Code provides here.

## The recipe, layer by layer

For the composer, back to front:

1. **Behind it:** the message timeline on a flat canvas (near-white or black), mostly text, sometimes code blocks and images; it moves only when the user scrolls or a message streams in.
2. **Glass body:** one pseudo-element with `backdrop-filter: blur(12px) saturate(1.14)` (dark `16px`, `1.08`) and a fill of the surface's own opaque colour at 80%.
3. **Content:** the editor and its buttons, painted on top with no filter of their own.
4. **Edge:** a separate pseudo-element drawing a 1 px low-alpha border that follows the radius; in dark, an extra 1 px inset top line at 3% white.
5. **Elevation:** light, a barely-there `0 1px 2px` at 5% black; dark, nothing.
6. **Texture, highlight gradients, rim light, noise:** none.
7. **Text contrast:** carried entirely by the 80% fill: whatever passes under it is reduced to a fifth of its contrast and then blurred, so text on the composer reads like text on a card.
8. **States:** the glass itself does not change on hover, press or focus; controls inside it have their own states.
   The glass button variant changes only its border alpha on hover and press (`button.tsx:64`).
9. **Light versus dark:** fill colour, outline colour, blur and saturation amounts, the dark-only inset top line and the shadow.

What the effect depends on:

- **High-alpha fill in the surface's own colour (80% to 84%).**
  This is why it never looks like a "glass coat": at rest it is the card; the glass only shows when something passes behind.
- **One moderate backdrop blur (12 to 16 px) with a mild saturation boost (1.08 to 1.14).**
  The blur turns passing text into soft grey smears instead of a readable ghost; the saturation keeps coloured content (images, syntax colours) from going muddy.
- **A 1 px low-alpha hairline on its own layer, plus a quiet shadow.**
  The hairline gives the edge without any rim lighting.

What is incidental: the dark 3% inset top line (nearly invisible), the colour-theme overrides, the attached-banner seam gradients, the contrast-boost variable, and putting the body on `::before` (done so attached banners can take over the glass; `ComposerSurface.tsx:23-25`).

What makes it cheap to paint:

- One filtered layer per surface, never a second filtered ring.
- The filtered regions are small (a composer about 46 rem wide and a few lines tall; menus and tooltips) and rarely overlap; an attached banner hides the card's own glass so the two never stack (`ComposerSurface.tsx:23`, `:44`).
- What is under the glass changes only on scroll or streaming, so the blur is recomputed rarely; no animation runs under it at rest.
- Animations nearby are duty-cycled with `steps()` so the compositor redraws a few frames per cycle (`index.css:309-327`), which shows the authors care about this cost.

## Why it works in T3 Code, and whether Parada has the same conditions

In T3 Code the glass works because:

- the backdrop is high-contrast content (dark text on near-white, light text on black) on a flat canvas, so even 20% of it, blurred, shows as visible smears when it scrolls behind;
- it moves only under the user's hand, so the material reveals itself as feedback to scrolling and stays still otherwise;
- at rest it is an ordinary card, so it never costs legibility and never looks decorative.

In other words, T3 Code's glass is a functional detail, not a visual style: in a still screenshot, light or dark, the composer reads as a plain card with a hairline.

Parada's conditions differ:

| Condition | T3 Code | Parada | Consequence |
| --- | --- | --- | --- |
| Backdrop contrast | high (text on flat canvas) | low in light: the basemap is muted to 12% of its saturation (`src/map/basemap.ts:9`) and pale grey; moderate in dark | in light, 15-20% of a pale grey map, blurred, is nearly invisible: the pane will read as white |
| Colour behind | images and code | only the route line, stops and bus markers are saturated (`src/map/controller.ts:183`) | saturation boost under the glass can bring back some route colour; nothing else is coloured |
| Movement behind | on scroll only | the map pans, zooms and redraws buses; the sheet itself is dragged | Parada's backdrop moves more, which shows the material more, but also costs more (below) |
| Size of glass | small composer and menus | full-width sheet up to most of the screen on phones, 400 px side panel the full height on desktop | the expensive part is Parada's, not T3 Code's |
| Overlap | avoided by design | the phone tab bar floats over the sheet's foot (`src/ui/styles/app.css:515-516`) | two filtered layers stacked there unless one of them goes opaque |

Honest substitutes for what Parada lacks:

- **Saturate the map under the glass only.**
  `saturate(1.6)` to `saturate(2)` in the glass's own filter multiplies the 12% chroma left in the basemap and the route colours, without touching the map elsewhere; it costs nothing extra in the same filter.
- **A tinted fill instead of white.**
  A cool grey fill (Parada's `--gray-100` or `--gray-50` family) makes the pane a visibly different material from Padrão's pure white, even over a pale map.
- **Thinner glass where there is no text.**
  The grabber band and the pane's outer margin can carry a lower fill alpha than the text area, so the map shows where text never sits.

What cannot be had with cheap CSS:

- a sharp, refracted backdrop through a clear face (the "liquid glass" look) without SVG or WebGL displacement, which the owner ruled out;
- a readable map under text: if text keeps 4.5:1 over any map, the face must hide most of the map;
- a light-theme glass that reads as glass in a still screenshot over a muted near-white map, without either tinting the glass or saturating the backdrop well beyond the map's own look.

## Mapping onto Parada

Selectors keep today's key `data-style='vidro'`; rename it with the "Glass" rename.
Every value below is a starting point to be measured on screen, not a calibrated result.

### Principles taken from T3 Code

1. One filtered layer per surface, on the surface's `::after`, as Parada already does; the 2-3 px ring with its own `backdrop-filter` (`vidro.css:61-84`) goes, so every surface has one filter instead of two.
2. Fill in the surface's own colour at high alpha; no separate sheen gradient, no well gradients, no pill glow.
3. Edge as a 1 px low-alpha hairline (Parada's `--shadow-menu` already starts with a 1 px ring, so it can carry the edge alone).
4. Text directly on the glass, no frost plates; the pane fill is chosen so that text keeps contrast over the worst map.
5. Content fades into the scroll edges with a mask, as T3 Code's timeline does under its header, so nothing is sliced flat.

### Tokens (replaces the Vidro block in `src/ui/styles/tokens.css:337-563`)

```css
:root[data-style='vidro'] {
  --radius-control: 999px;
  --radius-surface: 16px;
  --radius-floating: 999px;
  --radius-fullscreen: 24px;

  /* Chrome: chip, light/dark button, map controls, tab bar. */
  --glass-blur: 12px;
  --glass-fill: color-mix(in srgb, var(--gray-50) 88%, transparent);
  --glass-filter: blur(var(--glass-blur)) saturate(1.8);
  --glass-edge: inset 0 0 0 1px rgba(16, 18, 22, 0.08);

  /* Pane: sheet and side panel. Text sits on it directly. */
  --pane-blur: 16px;
  --pane-fill: color-mix(in srgb, var(--gray-50) 88%, transparent);
  /* The grab band carries no text, so the map shows more there. */
  --pane-fill-thin: color-mix(in srgb, var(--gray-50) 62%, transparent);
  --pane-filter: blur(var(--pane-blur)) saturate(1.8);
  --pane-edge: inset 0 0 0 1px rgba(16, 18, 22, 0.08);

  --color-bg-hover: rgba(16, 18, 22, 0.05);
  --color-bg-selected: rgba(16, 18, 22, 0.08);
  --color-bg-sunken: rgba(16, 18, 22, 0.04);
}

/* Dark: twin blocks for prefers-color-scheme and data-theme='dark', as today. */
:root[data-style='vidro'][data-theme='dark'] {
  --glass-blur: 16px;
  /* A ceiling on the backdrop (labels and buses at most 0.6) lets the fill stay translucent. */
  --glass-fill: color-mix(in srgb, var(--gray-900) 75%, transparent);
  --glass-filter: blur(var(--glass-blur)) brightness(0.6) saturate(1.4);
  --glass-edge: inset 0 0 0 1px rgba(255, 255, 255, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.04);
  --pane-fill: color-mix(in srgb, var(--gray-900) 75%, transparent);
  --pane-fill-thin: color-mix(in srgb, var(--gray-900) 55%, transparent);
  --pane-filter: blur(var(--pane-blur)) brightness(0.6) saturate(1.4);
  --pane-edge: inset 0 0 0 1px rgba(255, 255, 255, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.04);
  --color-bg-hover: rgba(255, 255, 255, 0.06);
  --color-bg-selected: rgba(255, 255, 255, 0.1);
  --color-bg-sunken: rgba(0, 0, 0, 0.26);
}
```

Fallbacks keep today's ladder (`tokens.css:526-563`), with fewer variables to reset:

```css
@media (prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active) {
  :root:root[data-style='vidro'] {
    --glass-fill: var(--color-bg-raised);
    --glass-filter: none;
    --pane-fill: var(--color-bg-surface);
    --pane-fill-thin: var(--color-bg-surface);
    --pane-filter: none;
  }
}
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  /* same block */
}
/* Runtime step-down (src/ui/vidro.ts): 1 = panes opaque, 2 = everything opaque. */
:root[data-style='vidro'][data-glass] {
  --pane-fill: var(--color-bg-surface);
  --pane-fill-thin: var(--color-bg-surface);
  --pane-filter: none;
}
:root[data-style='vidro'][data-glass='2'] {
  --glass-fill: var(--color-bg-raised);
  --glass-filter: none;
}
```

Because there are no plates, an opaque pane needs no extra reset: the pane simply becomes Padrão's surface with Vidro's radii.

### Chrome: status chip, light/dark button, map controls, tab bar

```css
:root[data-style='vidro'] :is(.chip-status, .theme-btn, .ctrl-group),
:root[data-style='vidro'] body > #app > .nav {
  position: relative;
  isolation: isolate;
  background: transparent;
  box-shadow: var(--shadow-menu);
}
:root[data-style='vidro'] :is(.chip-status, .theme-btn, .ctrl-group)::after,
:root[data-style='vidro'] body > #app > .nav::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: inherit;
  background: var(--glass-fill);
  -webkit-backdrop-filter: var(--glass-filter);
  backdrop-filter: var(--glass-filter);
  box-shadow: var(--glass-edge);
  pointer-events: none;
}
```

The light/dark button keeps its press layer on `::after` today (`vidro.css:95-103`), so its glass would move to `::before`, or the press layer would; either way, one filtered layer.
The status dot keeps its opaque ring (`vidro.css:113-116`).
Phone tab bar over the sheet's foot: give the bar `--glass-fill` without a filter when it sits on the sheet (the sheet's own glass is already behind it), so the two filtered regions never stack.

### Pane: sheet and side panel

One continuous glass pane, text straight on it, every block on the pane's shared left edge at Padrão's inset.

```css
:root[data-style='vidro'] .panel {
  background: transparent;
  isolation: isolate;
}
:root[data-style='vidro'] .panel::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: inherit;
  /* Thin glass across the grab band (about 28 px), text-grade glass below it. */
  background: linear-gradient(
    var(--pane-fill-thin) 0 var(--space-6),
    var(--pane-fill) var(--space-7)
  );
  -webkit-backdrop-filter: var(--pane-filter);
  backdrop-filter: var(--pane-filter);
  box-shadow: var(--pane-edge);
  pointer-events: none;
}
:root[data-style='vidro'] .sheet { box-shadow: var(--shadow-fullscreen); }
:root[data-style='vidro'] .panel.side { box-shadow: var(--shadow-menu); }

/* Content fades into the scroll edges instead of being cut (T3 Code's topbar-scroll-fade idea). */
:root[data-style='vidro'] .panel-body {
  --fade: var(--space-4);
  -webkit-mask-image: linear-gradient(transparent, #000 var(--fade), #000 calc(100% - var(--fade)), transparent);
  mask-image: linear-gradient(transparent, #000 var(--fade), #000 calc(100% - var(--fade)), transparent);
}
@media (forced-colors: active) {
  :root[data-style='vidro'] .panel-body { -webkit-mask-image: none; mask-image: none; }
}
```

The whole "frost plates" section (`vidro.css:118-164`) and the in-pane dock frost (`vidro.css:168-213`) are deleted, not restyled: `.view-head`, section titles, rows, facts and hints return to Padrão's geometry, which already aligns the header with its back button.
The mask is on the scroll container, never on the filtered `::after`, so the glass itself is not faded.
The mask fades the first and last 16 px of content even at rest; when the list is scrolled to the top, the first row sits inside that band, so the fade height must be checked against the view head's top padding (or applied only once the list has scrolled, as T3 Code does with `topFadeEnabled`).
Tags, `.warn-text` and `.state-note` keep their own faces only if contrast measurement says they need them; over an 88% pane they should not.

### Shapes, press and selection

T3 Code's glass has no press physics, travelling rim, pill glow or wells.
Keeping capsule radii, the 0.96 press scale and the contact highlight is a Parada decision, not part of this recipe; the travelling rim, the release wave and `--pill-glow` are the pieces most likely to read as decoration next to quiet glass.

### Contrast estimates (worst backdrop, before blur)

Arithmetic only, ignoring the blur's averaging, which in practice makes the backdrop much less extreme than a solid black or white field.

- **Light pane, 88% `--gray-50` over pure black:** face about `rgb(217 218 218)`, relative luminance about 0.69.
  `--color-text-secondary` (`--gray-600`, `#5b636e`, luminance about 0.123) on it: about 4.3:1, just under 4.5.
  So the light text-grade fill must be about 90% (face about `rgb(222)`, 4.5:1), or the fill must be white rather than `--gray-50`; this is the price of guaranteed contrast without a luminance floor in the filter.
  Primary text (`--gray-ink`) is about 12:1.
- **Dark pane, 75% `--gray-900` over pure white, after `brightness(0.6)`:** the backdrop is capped at about `rgb(153)`, so the face is at most about `rgb(60 61 63)`, luminance about 0.045.
  `--color-text-secondary` (`--gray-350`, `#a3aab4`, luminance about 0.40) on it: about 4.7:1.
- **Thin grab band:** no text; the grabber is a meaningful graphic and needs 3:1, which the light `--color-bg-track` grabber will not reach over 62% glass on every map; give it `--color-text-secondary` as Vidro does today (`vidro.css:110-112`) and measure.
- **Chrome:** same fills as the pane, same numbers.

Must be measured on screen, with `docs/design/r2/contrast.mjs` and forced black and white backdrops as the builder did: secondary text and direction-coloured text ("Ida", "Volta") on the pane in both themes, the grabber, tags, the status chip's text and dot, icon buttons in the map controls, and every one of these at step-down levels 1 and 2.
The light text-grade fill (88% to 92%, white versus `--gray-50`) must be settled by that measurement.

### Paint cost

- Filtered layers drop from two per surface to one: today the chip, control group, tab bar and sheet each carry a filtered body and a filtered ring; after, one each.
- What does not change is the dominant cost: a blur over a large region whose backdrop is a WebGL map that repaints on every pan, zoom and bus redraw, so the browser re-blurs the whole sheet area on every frame the map moves.
  T3 Code never pays this: its glass is small and its backdrop changes only on scroll.
- A 16 px pane blur costs more per frame than today's 8 px; if the step-down fires more often, 12 px is the fallback, at some loss of frost.
- The tab bar over the sheet is the one overlap; the CSS above removes it.
- The scroll-edge mask adds a compositing layer to the scroll container; it is static and cheap, but it belongs in the `pnpm perf --check` run with the rest.
- Existing measurements (`docs/design/review/vidro-implementation.md:99-113`) are CPU-throttled desktop runs, not a low-end Android phone; that gap remains.

## Verdict

### What this recipe will visibly improve over the current Vidro

- The pane becomes one surface: no plates, so full text width, headers aligned with their back button, no nested cards, nothing sliced at the scroll edges (clears audit findings V1-V6 and V12 in `docs/design/review/r2-slop-vidro.md`).
- The chrome loses its stacked layers (sheen, three-part highlight, ring with its own filter, wells, five-layer shadow): calmer, closer to a designed material, clears V10.
- Half the filtered layers, fewer variables, simpler fallbacks: an opaque fallback simply equals Padrão's surface.
- Dark Vidro keeps reading as glass, because the dark map behind it carries light labels and coloured routes that survive a 75% smoky fill.

### What will still fall short of "glass"

- In light, in a still screenshot, the T3 Code recipe gives a near-opaque pale card with a hairline.
  That is also what T3 Code's own composer looks like at rest in light; the effect the owner noticed shows when content moves behind it, and mostly in dark.
- Over Parada's muted near-white basemap, a text-grade fill (about 90%) leaves almost nothing of the map visible; the thin grab band and the saturation boost add a faint coloured smear where the route passes, not a clear material.
- The one-second tell between the two styles in light would come from the cool grey tint, the capsule radii and the detached pane, not from glass.
  Those are shape and tint, which is exactly the "rounded shapes with faint boxes" reading the owner already rejected, minus the boxes.
- Refraction, a sharp backdrop and a readable map under text are out of reach with cheap CSS.
- The paint cost over a constantly redrawn map stays real on low-end phones, and no measurement on such a phone exists yet.

### Recommendation

**(b) Remove the glass style**, and keep the single style aligned with Vercel's design system.
Reason: the T3 Code technique is cheap and well made, but its look is restraint: at rest it is indistinguishable from an opaque card.
Applied honestly to Parada's light theme it converges on Padrão, so it cannot pass the owner's own test (two styles told apart in one second in light) by glass alone, while it keeps a full-pane blur over a moving WebGL map on the phones Parada ranks above UI.
If the owner wants something from T3 Code without a second style, the transferable lessons for the single style are the scroll-edge mask under the view head (no glass, no blur) and, at most, T3 Code's quiet glass on the small floating chrome (chip, controls, tab bar) where the blurred region is small; that is a separate decision and would need the same contrast and `pnpm perf --check` evidence.

If the owner chooses (a) anyway, these checks prove it worked:

1. **One-second side-by-side, light theme:** Padrão and Glass, same view, phone width (line view, stop view, Início), shown to someone unfamiliar for one second each; they name which is which correctly in every pair.
   Same check in dark.
2. **No plates:** every text block's left edge in the pane measured within 1 px of the view head's text edge, in both styles (measured boxes, not eyeballed).
3. **Nothing sliced:** at the top and bottom of a scrolled list, no square-cut corners or half controls; screenshots at three scroll positions.
4. **Contrast:** `docs/design/r2/contrast.mjs` over forced black and white backdrops shows 4.5:1 for every text token and 3:1 for the grabber, icons and the status dot, light and dark, at step-down 0, 1 and 2.
5. **Fallbacks rendered, not read from source:** reduced transparency, more contrast, forced colours and no `backdrop-filter`, each equal to Padrão's surfaces with Glass radii.
6. **Cost:** `pnpm perf --check` passes, and the `vidro-runtime` scenario shows Glass within one frame of Padrão at p95 on phone and desktop; plus one run on a real low-end Android phone.
7. **Honesty states:** stale position, loading, timetable-only and inferred-line views rendered in Glass, light and dark (the eight rows the last audit could not cover).

## Licence

MIT permits copying, modifying and redistributing the code, on condition that the copyright notice and permission notice are included in all copies or substantial portions.
A handful of values (`blur(12px) saturate(1.14)` at 80%) and the general technique are not a substantial portion, and the CSS proposed above is written in Parada's own tokens, so it needs no attribution.
If any utility block is copied verbatim (for example `surface-glass` or `topbar-scroll-fade` from `index.css`), keep a comment with "Copyright (c) 2026 T3 Tools Inc., MIT License" and the licence text or a link to it.
`TRADEMARK.md` excludes T3 Code's names, logos and visual trade dress from the licence: do not name Parada's style after T3 Code, and do not copy its brand theme colours (for example the `t3-chat` theme's `#432d48` and `#241e28`, `ComposerSurface.tsx:20`).

## What I could not determine

- The compiled CSS: Tailwind was not run, so the resolved declarations above follow Tailwind 4's documented mapping (`bg-x/(--a)` to `color-mix(in oklab, …)`, `inset-shadow-2xs` to a 1 px inset line) rather than build output.
- How T3 Code looks on screen: I did not run it, so "near-opaque at rest" is computed from the colours, not observed.
- Which T3 Code surface the owner actually likes (composer, menus or dialogs); the composer is assumed.
- Real contrast in Parada: every ratio above is arithmetic on a worst-case solid backdrop; none was measured on a render.
- Paint cost on a real low-end Android phone, and Safari's handling of `backdrop-filter` with `brightness()` in the chain.
- Whether CSS filter functions run in sRGB or linear light in each browser, which shifts the dark ceiling value; calibrate on the rendered face as the builder did.
