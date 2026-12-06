# product-design: maintenance

For whoever edits this skill, not for whoever runs it (that is `SKILL.md`).

## Load order

`SKILL.md` first, always.
Then only the references its routing table names for the task.
`references/rules.md` is the one reference every Review loads.

## Where a change goes

Put each decision in the narrowest file that owns it:

- Parada's visual values and their measurements: `docs/DESIGN.md` and `src/ui/styles/tokens.css` (UI engineer). This skill links to them and never restates a value as its own.
- A checkable rule: `references/rules.md`, with a stable ID that is never renamed or reused.
- Product judgment for one surface: `references/surfaces.md`.
- A Vercel rule that conflicts with a Parada constraint: `references/conflicts.md`, both sides and the resolution.
- A question nobody has answered yet: `references/coverage-gaps.md`.
- A rule a linter can check without rendering, without likely false positives, and with a concrete fix: an ESLint rule, with the guidance kept here only as the reason (decision tree in `docs/vercel/FONTES.md` → source 5).

## Governance

- A new or changed rule needs a source (file and section), the reason it matters to riders, its exceptions, and the owner's or UI engineer's acceptance.
- One screenshot, one shipped file or one review comment never becomes a universal rule by itself.
- Vendored skills (`../VENDORED.md`) are never edited; Parada-specific notes go in their `PARADA-ADAPTER.md`.
- After any change under `.agents/skills/`, run `pnpm skills:sync` so `.claude/skills/` matches.

## Decision record

Use this shape when a decision is proposed (from source 5, "Start with repeated decisions"):

```markdown
# Decision: {name}

Status: proposed | accepted | rejected
Scope:
Decision:
Rationale:
Evidence:
Exceptions:
Bad example:
Good example:
Open decisions:
```
