# Vendored skills

Skills copied unchanged from upstream, from two sources: Vercel (below) and MengTo (second half of this file).
Never edit a vendored file: Parada-specific guidance goes in the `PARADA-ADAPTER.md` beside it or in `product-design`.
To update, copy the upstream folder again at a newer commit, then update the commit and date below.

# Source 1: Vercel

## Source

- Repository: https://github.com/vercel-labs/agent-skills
- Commit: `5a37a6329fbad3666c3207392a6a7c0110e92efb` (2026-11-20), copied 2026-12-05.
- The `*.zip` bundles in upstream `skills/` are packaged copies of the same folders and were not copied.

## Licence

- The repository has no `LICENSE` file and GitHub detects no licence (`gh api repos/vercel-labs/agent-skills` → `license: null`).
- Its `README.md` ends with `## License` / `MIT`, without a copyright line.
- `composition-patterns`, `react-best-practices` and `react-view-transitions` also declare `license: MIT` in their `SKILL.md` frontmatter; `web-design-guidelines` and `writing-guidelines` declare none.
- The rule texts those two skills apply live in their own repositories, both with an MIT `LICENSE` file:
  - `vercel-labs/web-interface-guidelines` (Copyright (c) 2025 Vercel Labs): bundled verbatim in `web-design-guidelines/references/command.md`, pinned to commit `434b7f91364665f2f733b310ec54809bf8f37937` with SHA-256 `d246b026f4f29b5823a9cc857f9edf3d2507002e055e32040cadeaf3b38e0234` (re-checked 2026-12-05). Licence text: `docs/vercel/LICENSE-web-interface-guidelines.txt`.
  - `vercel-labs/writing-guidelines` (Copyright (c) 2026 Vercel Labs): fetched at review time by `writing-guidelines`; a pinned copy is in `docs/vercel/writing-guidelines-command.md`. Licence text: `docs/vercel/LICENSE-writing-guidelines.txt`.

## What was vendored

| Folder                    | Upstream `name`                 | Applies to Parada                                                                                   | Read first                                                         |
| ------------------------- | ------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `web-design-guidelines/`  | `web-design-guidelines`         | Fully: framework-agnostic UI review rules                                                           | `product-design/references/rules.md` for the Parada-checked subset |
| `writing-guidelines/`     | `writing-guidelines`            | Partly: written for English docs pages; its prose rules inform pt-BR UI copy                        | `writing-guidelines/PARADA-ADAPTER.md`                             |
| `composition-patterns/`   | `vercel-composition-patterns`   | Partly: component API design holds for Preact; React 19 API rules do not                            | `composition-patterns/PARADA-ADAPTER.md`                           |
| `react-best-practices/`   | `vercel-react-best-practices`   | Partly: bundle, client and JS rules hold; server, Next.js and most hook rules do not                | `react-best-practices/PARADA-ADAPTER.md`                           |
| `react-view-transitions/` | `vercel-react-view-transitions` | Partly: browser API and CSS recipes hold; the `<ViewTransition>` component does not exist in Preact | `react-view-transitions/PARADA-ADAPTER.md`                         |

## What was left out, and why

| Upstream skill           | Why it is not here                                                                                                           |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `react-native-skills`    | Parada is a web PWA; there is no React Native code.                                                                          |
| `deploy-to-vercel`       | Parada deploys to Cloudflare Pages (`docs/publicacao.md`); this skill deploys to Vercel.                                     |
| `vercel-cli-with-tokens` | Manages Vercel projects through the Vercel CLI; Parada has no Vercel project.                                                |
| `vercel-optimize`        | Reads Vercel observability and billing through the Vercel CLI; Parada's measurements live in `.perf/` (`pnpm perf --check`). |

# Source 2: MengTo

## Source

- Repository: https://github.com/MengTo/Skills
- Commit: `2f8cb46167bec49ee3c4a6ca37972fc065b6b47e` (2026-12-05T16:41:14+08:00), copied 2026-12-05.
- Upstream paths: `agent-skills/ui/<name>/` and `agent-skills/web-design/<name>/`; copied flat to `.agents/skills/<name>/`.
- Only text files were copied (`*.md`, `*.yaml`, `*.html`, `*.json`), byte for byte.
  Binary demo assets were not copied: every `demo/preview.jpg`, the photographs under `demo/assets/` (for example `moss-glass-controls/demo/assets/fern.jpg`, the `page-*.jpg`/`.webp` files), whose provenance and licence the repository does not state, and the bundled `segmented-field-menu/demo/assets/three.min.js` with its `THREE-LICENSE.txt`.
  The `demo/index.html` studies therefore render without their images; read them as code, not as screenshots.
- The `demo/source.json` files are upstream provenance metadata (a design-gallery export); kept unchanged, not instructions.

## Licence

- MIT, `LICENSE` at the repository root: "Copyright (c) 2026 Meng To". GitHub path checked in the clone at the commit above.
- Full text, as the licence requires for copies: `LICENSE-mengto-skills.txt` beside this file.
- `agents/openai.yaml` files are Codex interface metadata; Claude Code and the other agents here ignore them.

## How these skills apply

Parada has one visual style, Vercel/Geist (`docs/DESIGN.md`).
The second style these skills built, "Vidro", was retired on 2026-12-05 at the owner's request: glass over a moving map cost legibility and frame time for no gain in the rider's task (`docs/design/glass-t3code.md`, spec archived in `docs/design/arquivo/DESIGN-TEMA-2.md`).

- `no-ai-design-slop` and `audit-ai-design-slop` stay in force for every screen.
- The seven glass skills (`moss-glass-controls`, `segmented-field-menu`, `shade-glass-button-press`, `refract-liquid-glass`, `glass-dark-ui`, `css-border-gradient`, `beautiful-shadows`) stay on disk as vendored copies but are **not in use**: they restyle nothing, and none is loaded for Parada work unless the owner asks for glass again.

## What was vendored

| Folder                      | Upstream path                                 | Why it earns its place                                                                                                                                   | Read first                                   |
| --------------------------- | --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `no-ai-design-slop/`        | `agent-skills/ui/no-ai-design-slop`           | Owner-named. Passive quality gate while building. In use.                                                                                                | `no-ai-design-slop/PARADA-ADAPTER.md`        |
| `audit-ai-design-slop/`     | `agent-skills/ui/audit-ai-design-slop`        | Owner-named. Removal-first review. In use.                                                                                                               | `audit-ai-design-slop/PARADA-ADAPTER.md`     |
| `moss-glass-controls/`      | `agent-skills/ui/moss-glass-controls`         | Not in use (Vidro retired 2026-12-05). Owner-named. Rim, top inset, press timing and perimeter light for Vidro's floating controls.                      | `moss-glass-controls/PARADA-ADAPTER.md`      |
| `segmented-field-menu/`     | `agent-skills/ui/segmented-field-menu`        | Not in use (Vidro retired 2026-12-05). Owner-named. The housing-and-plate segmented dock is Vidro's tab bar.                                             | `segmented-field-menu/PARADA-ADAPTER.md`     |
| `shade-glass-button-press/` | `agent-skills/ui/shade-glass-button-press`    | Not in use (Vidro retired 2026-12-05). Owner-named. Its contact/activation/cancel event model holds; its shader does not.                                | `shade-glass-button-press/PARADA-ADAPTER.md` |
| `refract-liquid-glass/`     | `agent-skills/ui/refract-liquid-glass`        | Not in use (Vidro retired 2026-12-05). Owner-named. Kept as the reference for what Vidro deliberately does not do (map-to-texture refraction).           | `refract-liquid-glass/PARADA-ADAPTER.md`     |
| `glass-dark-ui/`            | `agent-skills/web-design/glass-dark-ui`       | Not in use (Vidro retired 2026-12-05). Frosted-panel recipe (fill, sheen, inset highlight, blur) that Vidro's tokens start from.                         | `glass-dark-ui/PARADA-ADAPTER.md`            |
| `css-border-gradient/`      | `agent-skills/web-design/css-border-gradient` | Not in use (Vidro retired 2026-12-05). The two rim techniques (padding-box/border-box, masked `::before`) and when each one bleeds through translucency. | `css-border-gradient/PARADA-ADAPTER.md`      |
| `beautiful-shadows/`        | `agent-skills/web-design/beautiful-shadows`   | Not in use (Vidro retired 2026-12-05). Neutral layered elevation values for Vidro's light shadows.                                                       | `beautiful-shadows/PARADA-ADAPTER.md`        |

## What was left out, and why

Of the named candidates:

| Upstream skill                                        | Why it is not here                                                                                                                                                    |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ui/design-first-ui-prompting`                        | Prompt skeleton for image-generation models (canvas size, copy to render); Parada's specs are `docs/DESIGN.md` and `docs/design/arquivo/DESIGN-TEMA-2.md`.            |
| `dark-glass-clean-layout`                             | A full-page workspace direction (rails, corner markers, mono micro-labels, drifting cards); `no-ai-design-slop` flags most of it for a map utility.                   |
| `progressive-blur`                                    | A stack of masked `backdrop-filter` layers (blur 0.5 to 32 px); too costly over a WebGL map redrawn every frame on low-end phones.                                    |
| `css-alpha-masking`                                   | Edge fades for horizontally scrolling content; Parada has no horizontal scroller (`.chips` wraps).                                                                    |
| `number-details`                                      | Decorative 01/02/03 markers; Parada numbers carry data (minutes, lines, fleet numbers), never ornament. Ships stock photographs.                                      |
| `skeuomorphic-ui`, `high-contrast-skeuomorphic-clean` | Full tactile art directions with heavy shadow stacks; Vidro takes press and depth from `moss-glass-controls` and `beautiful-shadows` instead. Ship stock photographs. |
| `animation-systems`                                   | Motion durations for marketing pages; Parada's motion is fixed in `docs/DESIGN.md` → "Motion" and Vidro changes only press timing.                                    |

The rest of `agent-skills/web-design/`, by family:

| Family                                                                                                                                              | Why it is not here                                                                                        |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| WebGL and 3D scenes (`threejs*`, `globe*`, `cobejs`, `vantajs`, `webgl-*`, `unicorn-studio`, shader backgrounds)                                    | A second WebGL context or a library over the map costs GPU and bytes the phones here do not have.         |
| Scroll storytelling and GSAP (`gsap*`, `scroll-*`, `cinematic-*`, `horizontal-scroll-scenes`, `animation-on-scroll`, `masked-reveal`, word reveals) | Parada has no long scrolling page; the panel is a list and the map is the canvas.                         |
| Cursor and pointer effects (trails, ripples, hover reveals, particles, physics)                                                                     | Riders use touch; decoration a finger never sees, and motion the guidelines reject.                       |
| Art-directed page styles and landing systems (editorial, neoclassical, paper, agency, colour-named systems, pricing, landing-page, logos)           | Marketing-page directions; Parada's style is set by `docs/DESIGN.md` and, for Vidro, by the skills above. |
| Generators and tooling (`image-to-code`, `html-demo`, `tailwindcss`, `build-awwwards-quality-sites`)                                                | Image-model or framework workflows; Parada is plain CSS tokens and Preact, without Tailwind.              |
