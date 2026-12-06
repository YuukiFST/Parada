# Parada adapter: writing-guidelines

Not part of the vendored skill (see `../VENDORED.md`).
Read this before applying the skill to Parada.

## Use the pinned copy

The vendored `SKILL.md` fetches its rules from the `main` branch on every run.
Review against the pinned copy in `docs/vercel/writing-guidelines-command.md` (commit `83e2316b034cf572400513538e4e4da01c4cc742`, read 2026-12-05) so two reviews of the same text agree; fetch `main` only to see whether the rules changed.

## What the rules are for

They govern English documentation pages on vercel.com.
Parada's interface copy is pt-BR (`src/ui`), its docs are a mix of pt-BR and English, and none of them are MDX pages.

## Applies to Parada's pt-BR interface copy

Through `product-design/references/copy.md`, which states each rule in its pt-BR form:

- "Voice & tone": active voice, short sentences, present tense, no rhetorical questions.
- "Banned words", in their pt-BR form: `fácil`, `simples`, `rápido` describing the rider's action; `muito`, `só`, `realmente` as filler.
- "Concision": a number instead of a vague quantifier ("~12 min", not "em breve").
- "Punctuation & typography": `…` not `...`; loading states end with `…`; no em dash as punctuation.
- "Data sizes & units": number, space, unit (`30 s`, `500 m`).

## Applies to Parada's Markdown docs

"Headings" (sentence case), "Lists", "Code" (language tag on every block), "Links" (anchor text names the destination).

## Does not apply

- `meta.contentType`, `meta.navLabel`, `<Steps/>`, MDX, dashboard deep links, AI Gateway links, "Models in examples", "Money & pricing pages", "Placeholders" (Vercel docs conventions).
- "AI workflow" → "Disclose AI use in the PR": the repository owner's commit and PR rules forbid AI attribution, and the owner's rules win.
- "Source formatting" → "Don't hard-wrap paragraphs": Parada's agent docs put one sentence per line, so a diff shows which sentence changed.
