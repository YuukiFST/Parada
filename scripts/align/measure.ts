/// <reference lib="dom" />
/**
 * In-page alignment measurement for docs/DESIGN.md → "Alignment". `measureAlignment` runs inside the
 * page (Playwright serialises it), reads `getBoundingClientRect()` of the elements that must share an
 * edge or a centre line (and, for icon glyphs, the rendered ink box: geometry bounds plus half the
 * non-scaling stroke), and returns one row per pair whose difference is over the tolerance.
 * Used by scripts/align-check.ts (report) and e2e/specs/alignment.spec.ts (gate).
 */

export interface Miss {
  rule: string;
  what: string;
  expected: number;
  actual: number;
  diff: number;
}
export interface Report {
  checked: number;
  misses: Miss[];
}

/** Self-contained: no imports or closures, it runs in the browser. */
export function measureAlignment(tol: number): Report {
  const misses: Miss[] = [];
  let checked = 0;
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const visible = (el: Element) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return false;
    if (el.closest('.sr-only, [hidden], [inert]')) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none';
  };
  const label = (el: Element) => {
    const cls = typeof el.className === 'string' ? el.className.split(/\s+/)[0] : '';
    const txt = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 28);
    return `${el.tagName.toLowerCase()}${cls ? `.${cls}` : ''}${txt ? ` "${txt}"` : ''}`;
  };
  const eq = (rule: string, what: string, expected: number, actual: number) => {
    checked++;
    const diff = actual - expected;
    if (Math.abs(diff) > tol)
      misses.push({ rule, what, expected: r2(expected), actual: r2(actual), diff: r2(diff) });
  };

  /** Rendered ink box of an inline SVG icon, in viewport px. */
  const ink = (svg: SVGSVGElement): DOMRect | null => {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const g of svg.querySelectorAll<SVGGraphicsElement>(
      'path, circle, rect, line, polyline',
    )) {
      const b = g.getBBox();
      const m = g.getScreenCTM();
      if (!m) continue;
      const cs = getComputedStyle(g);
      const stroked = cs.stroke !== 'none' && parseFloat(cs.strokeWidth) > 0;
      const half = stroked ? parseFloat(cs.strokeWidth) / 2 : 0; // non-scaling: already px
      const pts = [
        new DOMPoint(b.x, b.y).matrixTransform(m),
        new DOMPoint(b.x + b.width, b.y + b.height).matrixTransform(m),
      ];
      x0 = Math.min(x0, pts[0]!.x - half, pts[1]!.x - half);
      y0 = Math.min(y0, pts[0]!.y - half, pts[1]!.y - half);
      x1 = Math.max(x1, pts[0]!.x + half, pts[1]!.x + half);
      y1 = Math.max(y1, pts[0]!.y + half, pts[1]!.y + half);
    }
    return Number.isFinite(x0) ? new DOMRect(x0, y0, x1 - x0, y1 - y0) : null;
  };

  /** Centre of the cap height of the first line of text inside `el`. */
  const capCentre = (el: Element): number | null => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) =>
        n.textContent?.trim() && !n.parentElement?.closest('svg, .sr-only')
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_REJECT,
    });
    const node = walker.nextNode() as Text | null;
    if (!node || !node.parentElement) return null;
    const host = node.parentElement;
    // The text's own box (first line) is its font's content area: top = baseline - font ascent.
    const range = document.createRange();
    const start = node.textContent!.search(/\S/);
    range.setStart(node, start);
    range.setEnd(node, start + 1);
    const box = range.getClientRects()[0];
    if (!box) return null;
    const cs = getComputedStyle(host);
    const c = document.createElement('canvas').getContext('2d')!;
    c.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const m = c.measureText('H');
    const baseline = box.top + m.fontBoundingBoxAscent;
    return baseline - m.actualBoundingBoxAscent / 2;
  };

  const body = document.querySelector<HTMLElement>('.panel-body');
  if (!body || !visible(body)) return { checked, misses };
  const root = getComputedStyle(document.documentElement);
  const padX = parseFloat(root.getPropertyValue('--pad-x')) || 16;
  const br = body.getBoundingClientRect();
  const L = br.left + body.clientLeft + padX;
  const R = br.left + body.clientLeft + body.clientWidth - padX;
  const inPanel = (sel: string) =>
    [...body.querySelectorAll(sel)].filter((e) => visible(e) && !e.closest('.row, .map-card'));
  const rect = (e: Element) => e.getBoundingClientRect();

  // ---------------------------------------------------------------- leading content edge
  const START = [
    '.view-head > .view-title:first-child',
    '.view-sub',
    '.section-title',
    '.hint',
    '.state-note',
    '.empty',
    '.loading',
    '.facts',
    '.planned-list',
    '.link-btn',
    '.notices',
    '.notice',
    '.segmented',
    '.search',
    '.seg-switch',
    '.trip-steps',
    '.endpoints',
    '.dest-bar',
    '.panel-body > .btn',
    'section > .btn',
    '.follow > .btn',
    '.next-stop-banner',
    '.route-consent',
    '.footnote',
    '.trip-facts',
    '.stop-group-head',
  ];
  for (const e of inPanel(START.join(','))) {
    // Content that already sits inside an edge-aligned block is checked through that block.
    const parent = e.parentElement?.closest(`${START.join(',')}, .step, .actions`);
    if (parent && body.contains(parent) && parent !== e) continue;
    eq('edge-start', label(e), L, rect(e).left);
  }
  // Rows: the hover fill bleeds out, the leading slot starts on the content edge.
  // Inside a trip step the step's text column plays the content edge.
  const slot = 52;
  const textCol = slot + 12; // --slot + --slot-gap
  const startOf = (e: Element) => (e.closest('.step') ? L + textCol : L);
  for (const row of [...body.querySelectorAll('.row')].filter(visible)) {
    const first = row.firstElementChild;
    if (!first || !visible(first)) continue;
    const ml = parseFloat(getComputedStyle(first).marginLeft); // a slot may be a margin box
    eq('row-slot-start', label(row), startOf(row), rect(first).left - ml);
  }
  // A row's text column: after the 52 px slot when the row has one, else on the edge.
  for (const m of [...body.querySelectorAll('.row > .row-main')].filter(visible)) {
    const row = m.parentElement!;
    const want = startOf(row) + (row.firstElementChild === m ? 0 : textCol);
    eq('row-text-column', label(row), want, rect(m).left);
  }
  // Step content starts on the text column; its rail is centred in the slot.
  for (const st of [...body.querySelectorAll('.steps > .step')].filter(visible)) {
    const first = [...st.children].find(visible);
    if (first) eq('step-text-column', label(st), L + textCol, rect(first).left);
  }
  // Fields (search, destination bar): the leading glyph on the slot's centre line, text on the column.
  for (const f of [...body.querySelectorAll('.search, .dest-bar')].filter(visible)) {
    const svg = f.querySelector(
      ':scope > .search-icon svg, :scope > .icon-btn:first-child svg, :scope > .dest-bar-icon svg',
    );
    const i = svg && ink(svg as SVGSVGElement);
    if (i) eq('field-glyph-slot-centre', label(f), L + slot / 2, i.left + i.width / 2);
    const text = f.querySelector(':scope > input, :scope > .dest-bar-name');
    if (text) {
      const cs = getComputedStyle(text);
      eq(
        'field-text-column',
        label(f),
        L + textCol,
        rect(text).left + parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth),
      );
    }
  }
  // Any other icon button whose hit area reaches past an edge puts its glyph's ink on that edge.
  for (const b of [...body.querySelectorAll('.icon-btn')].filter(visible)) {
    if (b.closest('.view-head, .search, .dest-bar, .map-card, .endpoints, .loc-card')) continue;
    const svg = b.querySelector('svg');
    const i = svg && ink(svg);
    if (!i) continue;
    if (rect(b).left < L) eq('icon-ink-start', label(b), L, i.left);
    if (rect(b).right > R) eq('icon-ink-end', label(b), R, i.right);
  }
  // Header: the back glyph's ink on the leading edge, the trailing action's ink on the trailing edge.
  for (const head of [...body.querySelectorAll('.view-head')].filter(visible)) {
    const btns = [...head.querySelectorAll(':scope > .icon-btn')].filter(visible);
    const first = btns[0]?.querySelector('svg');
    const firstInk = first && ink(first);
    if (firstInk) eq('header-back-ink', label(head), L, firstInk.left);
    const lastBtn = btns.length > 1 ? btns[btns.length - 1] : null;
    const lastInk = lastBtn?.querySelector('svg') && ink(lastBtn.querySelector('svg')!);
    if (lastInk) eq('header-action-ink-end', label(head), R, lastInk.right);
    // One centre line through back, plate and action.
    if (firstInk) {
      const cy = firstInk.top + firstInk.height / 2;
      const plate = head.querySelector(':scope > .badge');
      if (plate && visible(plate))
        eq('header-centre', `${label(head)} plate`, cy, rect(plate).top + rect(plate).height / 2);
      // The icons sit on the title's first line.
      const title = head.querySelector(':scope > .view-title');
      if (title && visible(title))
        eq(
          'header-centre',
          `${label(head)} title`,
          cy,
          rect(title).top + parseFloat(getComputedStyle(title).lineHeight) / 2,
        );
      if (lastInk)
        eq('header-centre', `${label(head)} action`, cy, lastInk.top + lastInk.height / 2);
    }
  }
  // ---------------------------------------------------------------- map card (line and bus)
  // Phone: over the map, on the sheet's edges, so its content shares the panel's content grid;
  // desktop: inline at the panel's top. The back ink (or the plate) starts on the leading edge, the
  // last action's ink ends on the trailing one, facts start on the leading edge, and back, plate
  // and actions share one centre line.
  for (const card of [...document.querySelectorAll('.map-card')].filter(visible)) {
    const row = card.querySelector(':scope > .map-card-row');
    const kids = row ? [...row.children].filter(visible) : [];
    const first = kids[0];
    const backSvg = first?.matches('.icon-btn') ? first.querySelector('svg') : null;
    const backInk = backSvg ? ink(backSvg) : null;
    if (backInk) eq('card-back-ink', label(card), L, backInk.left);
    else if (first) eq('card-start', label(card), L, rect(first).left);
    const acts = row
      ? [...row.querySelectorAll(':scope > .map-card-actions > .icon-btn')].filter(visible)
      : [];
    const lastSvg = acts[acts.length - 1]?.querySelector('svg');
    const lastInk = lastSvg ? ink(lastSvg) : null;
    if (lastInk) eq('card-action-ink-end', label(card), R, lastInk.right);
    const plate = row?.querySelector(':scope > .badge');
    if (plate && visible(plate)) {
      const cy = rect(plate).top + rect(plate).height / 2;
      if (backInk) eq('card-centre', `${label(card)} back`, cy, backInk.top + backInk.height / 2);
      for (const a of acts) {
        const svg = a.querySelector('svg');
        const i = svg ? ink(svg) : null;
        if (i) eq('card-centre', `${label(card)} ${label(a)}`, cy, i.top + i.height / 2);
      }
    }
    const facts = card.querySelector(':scope > .map-card-facts');
    if (facts && visible(facts)) {
      const pl = parseFloat(getComputedStyle(facts).paddingLeft) || 0;
      eq('card-facts-start', label(card), L, rect(facts).left + pl);
    }
  }
  // Direction selector: equal segments.
  for (const sel of [...body.querySelectorAll('.segmented.line-dirs')].filter(visible)) {
    const segs = [...sel.children].filter(visible);
    for (const s of segs.slice(1))
      eq('selector-equal', label(s), rect(segs[0]!).width, rect(s).width);
  }
  // Line chips: on a row they start on the text column, in a header on the leading edge.
  for (const chips of [...body.querySelectorAll('.line-chips-row')].filter(visible)) {
    const main = chips.closest('.row-main');
    if (main) eq('chips-text-column', label(chips), rect(main).left, rect(chips).left);
    else if (chips.closest('.view-head')) eq('chips-start', label(chips), L, rect(chips).left);
  }
  // Stop row: the star's ink ends on the trailing edge.
  for (const b of [...body.querySelectorAll('.stop-row > .icon-btn')].filter(visible)) {
    const svg = b.querySelector('svg');
    const i = svg ? ink(svg) : null;
    if (i) eq('stop-row-star-end', label(b.parentElement!), R, i.right);
  }

  // ---------------------------------------------------------------- trailing content edge
  const END = ['.search', '.segmented', '.notices', '.seg-switch', '.endpoints', '.dest-bar'];
  for (const e of inPanel(END.join(','))) eq('edge-end', label(e), R, rect(e).right);
  for (const e of inPanel('.route-consent, .next-stop-banner, .notice'))
    eq('edge-end', label(e), R, rect(e).right);
  // Numbers at a row's end share the trailing edge.
  for (const row of [...body.querySelectorAll('.row')].filter(visible)) {
    const end = row.lastElementChild;
    if (!end || end === row.firstElementChild || !visible(end)) continue;
    if (end.matches('.row-main')) continue;
    eq('row-end', label(row), R, rect(end).right);
  }

  // ---------------------------------------------------------------- icon + text centre lines
  const PAIRS = ['.btn', '.dir-tag', '.seg-kicker', '.seg-count', '.pax', '.link-btn'];
  for (const host of [...body.querySelectorAll(PAIRS.join(','))].filter(visible)) {
    const svg = host.querySelector(':scope > svg');
    if (!svg || !visible(svg)) continue;
    const i = ink(svg as SVGSVGElement);
    const cap = capCentre(host);
    if (i && cap !== null) eq('icon-cap-centre', label(host), cap, i.top + i.height / 2);
  }
  // Live dot with its fact.
  for (const dot of [...body.querySelectorAll('.live-dot')].filter(visible)) {
    const cap = capCentre(dot.parentElement!);
    if (cap !== null) eq('dot-cap-centre', label(dot.parentElement!), cap, rect(dot).top + 4);
  }

  // ---------------------------------------------------------------- vertical rhythm
  // The gap between two stacked blocks of the panel is a step of the spacing scale.
  const SCALE = [0, 4, 8, 12, 16, 20, 24, 32, 40];
  const stacks = [body, ...body.querySelectorAll(':scope > section, :scope > .notices')];
  for (const parent of stacks) {
    const kids = [...parent.children].filter(
      (k) => visible(k) && getComputedStyle(k).position !== 'absolute' && !k.matches('h2.sr-only'),
    );
    for (let i = 1; i < kids.length; i++) {
      const a = rect(kids[i - 1]!);
      const b = rect(kids[i]!);
      if (b.top < a.bottom - 0.5) continue; // side by side, not stacked
      const gap = b.top - a.bottom;
      const near = SCALE.reduce((x, y) => (Math.abs(y - gap) < Math.abs(x - gap) ? y : x));
      eq('rhythm', `${label(kids[i - 1]!)} → ${label(kids[i]!)}`, near, gap);
    }
  }

  // ---------------------------------------------------------------- chrome
  const chip = document.querySelector('.chip-status');
  const dot = chip?.querySelector('.dot');
  if (chip && dot && visible(chip)) {
    const cap = capCentre(chip);
    if (cap !== null)
      eq('chip-dot-cap-centre', label(chip), cap, rect(dot).top + rect(dot).height / 2);
    const theme = document.querySelector('.theme-btn');
    if (theme && visible(theme)) {
      eq(
        'topbar-centre',
        'chip vs theme',
        rect(chip).top + rect(chip).height / 2,
        rect(theme).top + rect(theme).height / 2,
      );
    }
  }
  const sheet = document.querySelector('.panel.sheet');
  const navBar = document.querySelector('body > #app > .nav');
  if (sheet && navBar && visible(navBar)) {
    eq('tabbar-sheet-start', 'tab bar', rect(sheet).left, rect(navBar).left);
    eq('tabbar-sheet-end', 'tab bar', rect(sheet).right, rect(navBar).right);
    if (chip && visible(chip))
      eq('chip-sheet-start', 'status chip', rect(sheet).left, rect(chip).left);
    const theme = document.querySelector('.theme-btn');
    if (theme && visible(theme))
      eq('theme-sheet-end', 'theme button', rect(sheet).right, rect(theme).right);
  }
  const sideNav = document.querySelector('.panel.side > .nav');
  if (sideNav && visible(sideNav)) {
    eq('side-tabs-start', 'tab row', L, rect(sideNav).left);
    eq('side-tabs-end', 'tab row', R, rect(sideNav).right);
  }
  const tabs = [...document.querySelectorAll('.nav-tab')].filter(visible);
  for (const t of tabs) {
    const svg = t.querySelector('svg');
    const text = t.querySelector('span');
    const cx = rect(t).left + rect(t).width / 2;
    const i = svg && ink(svg);
    if (i) eq('tab-icon-centre', label(t), cx, i.left + i.width / 2);
    if (text) eq('tab-label-centre', label(t), cx, rect(text).left + rect(text).width / 2);
  }
  if (tabs.length > 1) {
    const w = rect(tabs[0]!).width;
    for (const t of tabs.slice(1)) eq('tab-width', label(t), w, rect(t).width);
  }
  const ctrls = [...document.querySelectorAll('.map-controls > *')].filter(visible);
  if (ctrls.length > 1) {
    const right = rect(ctrls[0]!).right;
    for (const c of ctrls.slice(1)) eq('map-controls-end', label(c), right, rect(c).right);
  }
  for (const c of [...document.querySelectorAll('.ctrl')].filter(visible)) {
    const svg = c.querySelector('svg');
    const i = svg && ink(svg);
    if (!i) continue;
    eq('ctrl-glyph-centre-x', label(c), rect(c).left + rect(c).width / 2, i.left + i.width / 2);
    eq('ctrl-glyph-centre-y', label(c), rect(c).top + rect(c).height / 2, i.top + i.height / 2);
  }
  return { checked, misses };
}
