---
name: product-design
description: >-
  Entry point for anything a Parada rider sees, reads or does: shaping a flow, building or
  restyling a view or component, reviewing a diff or screenshot, rewriting pt-BR copy, or
  hardening loading, empty, offline, stale and error states. Covers the map, bottom sheet,
  line, stop and vehicle views, search, favourites and the status chip. Also use when engine
  or feed changes alter what a rider is told (an arrival, a position, a confidence). Skip
  for engine internals, tests or data scripts with no visible effect.
---

# Parada product design

Make the interface correct for a rider standing at a stop in Cuiabá, phone in one hand, in sun or at night, on a slow connection.
Working code is not enough: the rider must know which bus comes, when, and how far to trust that answer, and every state the product can reach must say so honestly.

The teachings here come from Vercel (sources in `docs/vercel/FONTES.md`).
Parada is not a Vercel product: Vercel's name, logo, logotype, triangle and other brand assets are never used in Parada, and Vercel's brand voice is not Parada's voice.
What carries over is the judgment: audience first, density, hierarchy, restraint, honest evidence, typographic and layout discipline.

## Operating contract

Adapted from Vercel's own `product-design` skill (`docs/vercel/FONTES.md` → source 5, "SKILL.md" → "Operating Contract"):

- **Start with the rider's job.** Name who acts, what they want to know or do, the object (line, stop, bus, trajeto) and what the system changes.
- **Precision before polish.** Parada's priorities are, in order: precision of positions and arrival times, runtime performance, UI quality. A UI change that blurs live versus planned, hides a confidence, or slows the map loses to the plainer version.
- **Evidence, not taste.** Trace each decision to product behaviour, `docs/DESIGN.md`, a rule in `references/rules.md`, or a measured number. Shipped code is evidence of what exists, not of what is right.
- **Separate facts from decisions.** Write assumptions and open product choices down; do not bury them in implementation.
- **Smallest coherent change.** Prefer a better default or clearer copy over new UI; prefer new UI over a new setting.
- **Decide before decorating.** Settle structure, semantics, interaction and states before colour, spacing or copy polish.
- **Every reachable state.** Loading, empty, sparse, populated, offline, stale, error; only states the product can enter.
- **Verify the real surface.** Code reading establishes behaviour; only a rendered screen establishes visual quality. Never claim visual verification from source alone.

## Request modes

Resolve the mode from the verb before acting; use the narrowest one the verb supports.
A URL, screenshot or file names the scope; it does not by itself authorise edits.

| Mode      | Typical request                                       | Behaviour                                                                                    |
| --------- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Shape     | "how should this work?", a feature without settled UI | Frame job, evidence, two alternatives, states, risks, open decisions. No edits unless asked. |
| Implement | "build", "fix", "improve"                             | Settle material decisions, then the smallest end-to-end change in scope.                     |
| Review    | "audit", "review", "what is wrong"                    | Findings only, P0–P3, each with file:line, source and fix. No edits unless asked.            |
| Copy      | "fix the copy", "rewrite these messages"              | pt-BR strings and accessible names only; report structural blockers.                         |
| Harden    | "polish", "edge cases", "production-ready"            | Keep the direction; fix states, resilience, responsive, accessibility.                       |

A material decision changes the rider's task, a default, a consequence, navigation, the interaction surface or the reachable states.
Token swaps and copy mechanics usually are not material.

## Decision authority

When sources disagree, the higher one wins:

1. The owner's explicit goal and constraints.
2. Measured product truth: precision invariants and budgets in `AGENTS.md`, `.perf/baselines.json`, data-source limits in `docs/fontes.md` and `README.md` → "Limitações conhecidas".
3. Parada's own design spec, `docs/DESIGN.md`, and the tokens in `src/ui/styles/tokens.css`.
4. `references/rules.md` and the other references here, including the recorded resolutions in `references/conflicts.md`.
5. The vendored Vercel skills in `.agents/skills/` (read their `PARADA-ADAPTER.md` first).
6. General interface heuristics.

## One visual style

Parada ships one style, Vercel/Geist, in light and dark: its values are `docs/DESIGN.md` and `tokens.css`, and every panel element sits on the content grid in `docs/DESIGN.md` → "Alignment".
`no-ai-design-slop` runs while building and `audit-ai-design-slop` while reviewing.
The second style, Vidro, was retired on 2026-12-05 (`docs/design/arquivo/DESIGN-TEMA-2.md`); the MengTo glass skills (`moss-glass-controls`, `segmented-field-menu`, `shade-glass-button-press`, `refract-liquid-glass`, `glass-dark-ui`, `css-border-gradient`, `beautiful-shadows`) are not in use and restyle nothing.

When design sources disagree, the order is (from `docs/design/review/R1-PLAN.md` → "Precedence"):

1. What the engine reports: nothing makes a position, direction or ETA look more certain than `VehicleView` says.
2. The owner's explicit requests.
3. Vercel (this skill, its references, the vendored Vercel skills).
4. Other references.

## Workflow

1. **Scope and mode.** Name the surface (`references/surfaces.md`) and the mode in your plan or review notes.
2. **Product context.** Read `docs/DESIGN.md` and the state that drives the surface (`src/state/`, `src/core/types.ts`) before proposing UI.
3. **Model the decision.** For Shape, Implement, Harden or a full Review, read `references/product-judgment.md` and write a short brief: rider, job, current behaviour, desired outcome, success signal, non-goals, consequence, open decisions.
4. **Map the states.** List entry points, regions, transitions, exits and every reachable state (`references/resilience.md`).
5. **Load the routed references** (table below), then decide and implement.
6. **Verify.** `pnpm check`; the E2E specs the change touches (`pnpm e2e`); `pnpm perf --check` when bytes, rendering or the map change; a rendered look at phone (390 × 844) and desktop widths in light and dark (`node abrir.mjs`, or `node scripts/design-shots.mjs`); keyboard order and focus; long names and empty data.
7. **Report what you loaded.** Name the references you read and cite them in findings, so a reviewer can tell a missing rule from an ignored one.

## Routing

| Need                                                                             | Load                                                                                               |
| -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Product, flow or component decision                                              | `references/product-judgment.md`                                                                   |
| Visual change: hierarchy, type, colour, spacing, surfaces                        | `references/interface-quality.md`, then `references/geist-foundations.md` for values               |
| A specific surface (map, sheet, stop, line, vehicle, search, favourites, status) | `references/surfaces.md`                                                                           |
| pt-BR copy, accessible names, terms                                              | `references/copy.md` + `references/glossary.md`                                                    |
| Loading, empty, offline, stale, long content, slow phones                        | `references/resilience.md`                                                                         |
| Reusable interaction (rows, live vs planned, toggles, sheet gestures)            | `references/patterns.md`                                                                           |
| Checking a diff                                                                  | `references/rules.md` (checklist), then the vendored `web-design-guidelines` for the full rule set |
| A Vercel rule that seems to fight a Parada constraint                               | `references/conflicts.md`                                                                          |
| Something none of the above covers                                               | `references/coverage-gaps.md`: say it is uncovered, do not invent a standard                       |
| Component API shape, Preact performance, view transitions                        | the vendored skill's `PARADA-ADAPTER.md`, then the skill                                              |
| Building or restyling anything visible                                           | `../no-ai-design-slop/PARADA-ADAPTER.md`, then the skill (passive gate)                               |
| Reviewing a screen, screenshot or diff                                           | `../audit-ai-design-slop/PARADA-ADAPTER.md`, then the skill, beside `references/rules.md`             |
| Alignment of any panel element                                                   | `docs/DESIGN.md` → "Alignment", then `node scripts/align-check.ts`                                 |

## Review procedure

A review loads `references/rules.md`, then `audit-ai-design-slop`, then the vendored `web-design-guidelines`.
A change to shared chrome is rendered in light and dark at 390, 320 and 1280 wide, and `e2e/specs/alignment.spec.ts` passes.

Optional, machine-local: the owner's `ui-polish` skill (from https://github.com/YuukiFST/agent-dotfiles) and its reference library may be installed at `~/.claude/skills/ui-polish/SKILL.md` and `~/.claude/ui-refs/` (on Windows `C:\Users\<user>\.claude\...`).
They are absent on other machines and in CI; when present, use them as a second-opinion craft review after this skill's checklist.
Where they disagree with this skill, the precedence above wins: `ui-polish` itself says the project's design system is the direction.

The owner's other links live where they are used: Vercel in `docs/vercel/FONTES.md`; MengTo (not in use) in `../VENDORED.md`; sb360-toolkit (measurement method, perf ratchet, Flashwright) in `docs/EVIDENCIAS.md` and `.perf/README.md`.

## Review output

Lead with findings, ordered by rider impact:

- **P0** blocks the primary job (wrong arrival, wrong line, unusable control) or misleads about live data in a way the rider cannot detect.
- **P1** likely task failure, a missing critical state, a misleading consequence, a major accessibility or responsive defect.
- **P2** friction, inconsistency, weak hierarchy, a recoverability gap.
- **P3** craft and consistency.

Each finding: `file:line` or rendered location, whether it was verified in a render or read from source, the rule ID or source, the rider consequence, the smallest fix.
