# Copy (pt-BR)

Load for any user-facing string or accessible name.
Every rider-facing string in Parada is Brazilian Portuguese; terms come from `glossary.md`.
Vercel's copy rules are written for English; each one below is stated in the form that holds in pt-BR.

## Voice

- **Active and direct.** "Procure pelo nome na busca", not "O ponto pode ser procurado na busca".
  Source: `.agents/skills/web-design-guidelines/references/command.md` → "Content & Copy" ("Active voice"); `docs/vercel/writing-guidelines-command.md` → "Voice & tone".
- **Imperative for actions, no pronoun needed.** pt-BR UI reads naturally without "você": "Toque no ponto", "Tente de novo". Avoid "nós" as the app's voice.
  Source: `.agents/skills/web-design-guidelines/references/command.md` → "Content & Copy" ("Second person; avoid first person").
- **No hype, no reassurance you cannot prove.** Avoid "fácil", "simples", "rápido", "preciso", "em tempo real" as claims; say what happens. "Ao vivo" is a state label, not a promise.
  Source: `writing-guidelines-command.md` → "Banned words"; `docs/vercel/design.md` → "Typography and rhythm" (the list of hype words and "Simplify language, never the claim").

## Precision words

- **Numerals for counts:** "3 ônibus ao vivo", never "três".
  Source: `.agents/skills/web-design-guidelines/references/command.md` → "Content & Copy" ("Numerals for counts").
- **Number, space, unit, glued with a non-breaking space:** "12 min", "500 m", "30 s". In JSX write `12 min`.
  Source: https://vercel.com/design/guidelines → "Vercel-specific" → "Copywriting" ("Separate numbers & units with a space"); `web-interface-guidelines.md` → "Content & Accessibility" ("Non-breaking spaces").
- **Qualifiers that change meaning stay:** "~12 min" for approximate, "programado" for timetable, "provável" for inferred, "estimado" for planned times at intermediate stops. Removing one to shorten a line is a precision regression (`product-judgment.md` → "Honest evidence").
- **No vague quantifiers:** "em breve", "daqui a pouco", "quase chegando" replace a number only when the number is not known; then say that it is not known.
  Source: `writing-guidelines-command.md` → "Concision".

## Typography in strings

- `…` (one character), never `...`; loading and in-progress states end with it: "Buscando ônibus…", "Carregando horários…".
  Source: `web-interface-guidelines.md` → "Content & Accessibility" ("Use `…` character") and "Feedback" ("Ellipsis … for loading states").
- Curly quotes “ ” in prose strings.
  Source: same section ("Curly quotes").
- No em dash as punctuation in sentences; use a colon, comma or full stop ("Sem conexão: as posições ao vivo aparecem quando a internet voltar.").
  Source: `writing-guidelines-command.md` → "Punctuation & typography"; `docs/vercel/design.md` → "Reject generated-design reflexes".
  Exception: Parada uses "—" as a glyph for "no value" (no line on a bus plate, no ETA); that is a data mark, not punctuation, and always has an accessible name.
- Sentence case for headings, buttons and tabs, as pt-BR does natively ("Linhas que passam aqui", "Seguir no mapa"). Vercel's Title Case rule is brand-specific and does not apply (`conflicts.md` → `conflict/title-case`).

## Messages that guide the exit

- An error or empty message says what happened and what to do next, in that order: "Este ponto não existe mais. Procure pelo nome na busca."
  Source: https://vercel.com/design/guidelines → "Vercel-specific" → "Copywriting" ("Error messages guide the exit"); `web-interface-guidelines.md` → "Content & Accessibility" ("No dead ends").
- Prefer stating what still works: offline, planned times and the network still work; say so.
- Button labels name the action and its object: "Seguir no mapa", "Tentar de novo", not "OK" or "Continuar".
  Source: https://vercel.com/design/guidelines → "Vercel-specific" → "Copywriting" ("Avoid ambiguity").

## Accessible names

- An icon-only button has an `aria-label` that names the action and object: "Adicionar este ponto aos favoritos".
  Source: `web-interface-guidelines.md` → "Content & Accessibility" ("Icon-only buttons have descriptive `aria-label`").
- A row's accessible name reads as one sentence in the same order a sighted rider scans it: line, destination, minutes, trust ("Linha 205 para Detran, carro 1116, em 5 minutos, previsão aproximada").
- Line numbers, fleet numbers and stop codes are identifiers: wrap them in `translate="no"` so browser translation leaves them alone.
  Source: `web-interface-guidelines.md` → "Content & Accessibility" ("`translate="no"` on brand names, code tokens, & identifiers").

## Locale

- Dates and times through `Intl.DateTimeFormat('pt-BR', …)`, numbers through `Intl.NumberFormat('pt-BR')`, or a helper that produces the same output; see `conflicts.md` → `conflict/intl-format` for the hot-path exception.
  Source: `web-interface-guidelines.md` → "Content & Accessibility" ("Locale-aware dates/times/numbers").
