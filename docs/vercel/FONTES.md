# Vercel sources

Where every Vercel teaching used in `.agents/skills/product-design/` comes from.
All sources were read on 2026-12-05.
The owner asked for "all of Vercel's teachings followed to improve the UX/UI of the project as far as possible" and named sources 1 to 6.
Parada is not a Vercel product and uses none of Vercel's brand assets.

## Files in this folder

| File | What it is | Why it may be stored here |
| --- | --- | --- |
| `design.md` | Verbatim copy of source 6 (SHA-256 `65917a5b4e9c119e5b65fe1ee5f0a0df66d23cd7a8c03245d4ece869dfe6a529`) | The owner authorised placing this file in the repository. |
| `web-interface-guidelines.md` | Verbatim `AGENTS.md` of `vercel-labs/web-interface-guidelines` at commit `434b7f91364665f2f733b310ec54809bf8f37937`: the rules of source 2 | MIT licence, text in `LICENSE-web-interface-guidelines.txt` |
| `writing-guidelines-command.md` | Verbatim `command.md` of `vercel-labs/writing-guidelines` at commit `83e2316b034cf572400513538e4e4da01c4cc742` | MIT licence, text in `LICENSE-writing-guidelines.txt` |
| `primeira-auditoria.md` | First dry-run audit of `src/ui/views/StopView.tsx` | Parada's own |

The blog posts, the Geist docs and the design engineer page have no stated licence for reuse, so only summaries and links are kept below.

## Licences found

| Source | Licence | Evidence |
| --- | --- | --- |
| `vercel-labs/agent-skills` | MIT, declared only in `README.md` → "License"; no `LICENSE` file, no copyright line, GitHub detects none | `gh api repos/vercel-labs/agent-skills` → `license: null` |
| `vercel-labs/web-interface-guidelines` | MIT, Copyright (c) 2025 Vercel Labs | `LICENSE` file; GitHub `MIT` |
| `vercel-labs/writing-guidelines` | MIT, Copyright (c) 2026 Vercel Labs | `LICENSE` file; GitHub `MIT` |
| `vercel/geist-font` (Geist typefaces) | SIL Open Font License 1.1; latest release v1.9.2 (2026-11-06) | GitHub `OFL-1.1` |
| vercel.com pages (blog, Geist docs, design pages, `design.md`) | none stated | `design.md` stored on the owner's authorisation only |

## Sources

### 1. Agent skills: https://github.com/vercel-labs/agent-skills

- **Read:** shallow clone at commit `5a37a6329fbad3666c3207392a6a7c0110e92efb` (2026-11-20).
- **Teaches:** packaged agent skills: Web Interface Guidelines review, writing review, React composition, React performance, React view transitions, React Native, Vercel deploy and CLI, Vercel cost optimisation.
- **In Parada:** five vendored unchanged in `.agents/skills/`, four left out; reasons and per-skill applicability in `.agents/skills/VENDORED.md`.
- **Re-fetch:** `git clone --depth 1 https://github.com/vercel-labs/agent-skills`

### 2. Web Interface Guidelines: https://vercel.com/design/guidelines

- **Read:** the page HTML (text extracted), the MIT repository behind it, and the review command bundled in `web-design-guidelines`.
- **Teaches:** checkable rules for interactions (keyboard, focus, targets, loading, URL state, gestures), animation, layout, content and accessibility, forms, performance, design (shadows, radii, contrast, theme), and a "Vercel-specific" copywriting section that the page says is not universal.
- **In Parada:** `product-design/references/rules.md` (checklist with IDs), `copy.md`, `conflicts.md`.
- **Re-fetch:** `curl -fsSL https://raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/AGENTS.md`; the page: `curl -sL https://vercel.com/design/guidelines`.

### 3. Geist design system: https://vercel.com/geist/introduction

- **Read:** `introduction`, `colors`, `typography`, `materials`, `grid` as Markdown.
- **Teaches:** a ten-step colour scale where each step has one job (backgrounds 100–300, borders 400–600, high-contrast fills 700–800, text 900–1000), gray versus gray-alpha, named type roles (heading, label, copy, button), materials that tie radius and shadow to elevation, and a grid component. The pages state no numeric contrast target and, in Markdown, no colour values.
- **In Parada:** `product-design/references/geist-foundations.md`, with the Geist typeface licence and byte cost for the owner's decision.
- **Re-fetch:** `curl -sL -H "Accept: text/markdown" https://vercel.com/geist/<page>.md` for `introduction`, `colors`, `typography`, `materials`, `grid`; at most one request per second.

### 4. Design engineer principles: https://vercel.com/design/engineer

- **Read:** the page HTML, text extracted.
- **Teaches:** six principles: obsess over usefulness; own the whole experience (every state, edge case, word and interaction); understand the constraints before choosing the solution; build for everyone and make complexity available, not required; make it excellent by scoping small and pushing back when clarity, craft, performance or trust is at risk; make the team better by turning repeated feedback into defaults, tools and systems.
- **In Parada:** the operating contract in `product-design/SKILL.md` and `references/product-judgment.md`.
- **Re-fetch:** `curl -sL https://vercel.com/design/engineer`

### 5. Teaching agents product design at Vercel: https://vercel.com/blog/teaching-agents-product-design-at-vercel

- **Read:** Markdown version (published 2026-06-25).
- **Teaches:** keep accepted product decisions in the repository as a `product-design` skill (`SKILL.md` that resolves a mode, routes to focused references, and owns the workflow; references for product judgment, interface quality, resilience, surfaces, copy, rules, glossary, patterns and coverage gaps; exemplars from shipped PRs), lint rules for what code can check, evals that test loading the skill separately from following it, and a human-approved evidence loop. Decisions must be observable ("Destructive actions use Verb + Noun"), not adjectives ("clear", "polished"). Includes a decision record template, a rule template with stable IDs, and a decision tree for linter versus agent guidance.
- **In Parada:** the shape of `.agents/skills/product-design/`, its `AGENTS.md` (governance) and the routing in the root `AGENTS.md`.
- **Re-fetch:** `curl -sL -H "Accept: text/markdown" https://vercel.com/blog/teaching-agents-product-design-at-vercel.md`

### 5a. `AGENTS.md` outperforms skills in our agent evals: https://vercel.com/blog/agents-md-outperforms-skills-in-our-agent-evals

- **Read:** Markdown version (published 2026-01-27), linked from source 5.
- **Teaches:** in Vercel's Next.js evals an available skill was never invoked in 56 % of cases and added nothing over no docs (53 %); explicit instructions to use it reached 79 %, and the wording mattered ("explore the project first, then invoke" beat "you MUST invoke"); a compressed docs index embedded in `AGENTS.md` reached 100 %. Their explanation: passive context removes the decision to look something up, is present every turn, and avoids ordering problems. Skills remain better for explicit, action-specific workflows. Recommendation: an index that points to retrievable files, compressed, plus "prefer retrieval-led reasoning over pre-training-led reasoning".
- **In Parada:** the root `AGENTS.md` carries the routing index itself (passive) instead of relying on the skill's description to trigger; it says to look at the code first, then read the named file; it uses the retrieval-led instruction.
- **Re-fetch:** `curl -sL -H "Accept: text/markdown" https://vercel.com/blog/agents-md-outperforms-skills-in-our-agent-evals.md`

### 6. design.md: https://vercel.com/design.md

- **Read:** Markdown, version `2.3.0` in its frontmatter; stored verbatim as `design.md`.
- **Teaches:** a skill for official Vercel-authored artifacts (reports, marketing pages, decks, social cards): audience job first, honest evidence (observation versus projection, keep qualifiers), composition with one focal relationship, relational vertical rhythm, monochrome with colour only for meaning, earned surfaces, data and table discipline, default stillness, a list of generated-design reflexes to reject, and foundation values (type scale, weights, neutrals, 4 px spacing, radii).
- **In Parada:** its judgment is carried into `interface-quality.md`, `product-judgment.md` and `copy.md`. Its brand rules (the Vercel mark, Vercel authorship, the `vbg-*` CSS API) do not apply: the file says itself it is not for product interfaces, and Parada is not Vercel's.
- **Re-fetch:** `curl -sL https://vercel.com/design.md -o docs/vercel/design.md`

## What could not be read

- The images in source 5a (eval charts and the compressed index screenshot): only their captions and the tables in the text were used.
- Geist colour values: the Markdown colour page lists the scales and their jobs but no hex or P3 values ("Right click to copy raw values" works only on the HTML page). None were needed, since Parada keeps its own ramp.
- The pre-extracted `design_guidelines.md` and `design_engineer.md` handed to this task were both a copy of the guidelines page's raw HTML, not text; the text was extracted again from the HTML.
