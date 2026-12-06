import { effect } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import {
  isWide,
  mapCardFolds,
  mapCardPx,
  measuredContent,
  measuredHalf,
  measuredPeek,
  navSpacePx,
  nominalHalfPx,
  reducedMotion,
  roomPx,
  SHEET_TOP_GAP,
  sheetHeightPx,
  sheetOverCard,
  sheetSnap,
  sheetTopGap,
  snapPx,
  viewportH,
  type Snap,
} from '../state/layout';
import { lastNav, navDepth, openingRoute, queryOf, route, type Route } from '../state/router';
import {
  clampRubber,
  nearest,
  project,
  releaseVelocity,
  sampleVelocity,
  springSettled,
  springStep,
  type SpringState,
} from './sheetPhysics';

const ORDER: Snap[] = ['peek', 'half', 'full'];
const SNAP_LABEL: Record<Snap, string> = {
  peek: 'recolhido',
  half: 'pela metade',
  full: 'expandido',
};
/** Sheet surface kept below the screen edge, shown only while a pull or the spring passes full. */
const OVERSCAN = 160;
/** Movement before a press on the handle becomes a drag. */
const DRAG_SLOP = 6;

/**
 * The snap a view opens at (LACUNAS-PONTOOS.md 3.a and 3.b): long lists to browse (Linhas,
 * Ajustes, the endpoint chooser) at full; the line and vehicle views at peek from any entry, so the
 * map shows the line or the bus under its card; the stop at half, its answer being a list; other views lift a collapsed sheet
 * to half. The opening tab stays at peek, so the map shows the rider's lines.
 */
export function openingSnap(view: Route['view'], current: Snap): Snap {
  if (view === 'lines' || view === 'settings' || view === 'choose') return 'full';
  if (view === 'line' || view === 'vehicle') return 'peek';
  if (view === 'stop') return 'half';
  return current === 'peek' ? 'half' : current;
}

/**
 * Sets the snap on every view change: `openingSnap` going forward, and on Back (or Forward) the snap
 * the rider left that history entry at. A change of the same view (another direction, a day type)
 * keeps the snap.
 */
export function startSheetBehavior(): void {
  let last: Route['view'] = openingRoute().view; // a view restored at startup also lifts the sheet
  let lastDepth = 0; // the opening tab is the first entry
  /** History depth → the snap that entry was left at (entries above a push are dropped). */
  const left = new Map<number, Snap>();
  // A list opened by the URL or as the first visit's tab never starts at peek, where it showed
  // the field and no row: Linhas at half (rows, and the map with its controls; the first visit has
  // nothing on the map yet), at full with a shared query (`?aba=linhas&busca=…`); Ajustes and the
  // chooser at full.
  const v0 = route.peek().view;
  if (v0 === 'lines') sheetSnap.value = queryOf('lines') ? 'full' : 'half';
  else if (v0 === 'settings' || v0 === 'choose') sheetSnap.value = 'full';
  effect(() => {
    const v = route.value.view;
    const depth = navDepth();
    const kind = lastNav.peek().kind;
    const prevView = last;
    const prevDepth = lastDepth;
    last = v;
    lastDepth = depth;
    if (v === prevView && depth === prevDepth) return;
    left.set(prevDepth, sheetSnap.peek());
    if (kind === 'push') for (const d of left.keys()) if (d >= depth) left.delete(d);
    const back = kind === 'pop' ? left.get(depth) : undefined;
    if (back) sheetSnap.value = back;
    else if (v !== prevView) sheetSnap.value = openingSnap(v, sheetSnap.peek());
  });
}

// ------------------------------------------------------------------ map controls follow the sheet

/** The map-control stack rides on the sheet's edge: same value, same frame, same transition. */
const controls = { el: null as HTMLElement | null, lift: 0, transition: '' };
function paintControls(): void {
  const el = controls.el;
  if (!el) return;
  el.style.transition = controls.transition;
  el.style.transform = `translateY(${-controls.lift}px)`;
}
/** Ref for the phone map-control stack; `null` detaches it (wide layout, unmount). */
export function bindMapControls(el: HTMLElement | null): void {
  if (controls.el && controls.el !== el) controls.el.style.transform = '';
  controls.el = el;
  paintControls();
}

// ------------------------------------------------------------------ snaps on content boundaries

/** A text line or a control: what a snap may never cut (docs/DESIGN.md → Layout). */
const CONTROL = 'a[href], button, input, select, textarea, label, [role="button"], [tabindex="0"]';
const hasOwnText = (el: Element): boolean => {
  for (const n of el.childNodes) if (n.nodeType === 3 && n.textContent!.trim()) return true;
  return false;
};

/**
 * The content-space top (px from the start of the scroll content) of the first text line or control
 * that a fold at `fold` would cut, or null when the fold cuts nothing. Walks only the subtrees that
 * cross the fold, so a long list costs a handful of rects.
 */
function firstCut(root: Element, fold: number, origin: number): number | null {
  let best: number | null = null;
  for (const el of root.children) {
    const r = el.getBoundingClientRect();
    if (r.height === 0 || r.width === 0) continue;
    const top = r.top - origin;
    const bottom = r.bottom - origin;
    if (bottom <= fold + 0.5 || top >= fold - 0.5) continue;
    const atomic = el.matches(CONTROL) || hasOwnText(el);
    const t = atomic ? top : firstCut(el, fold, origin);
    if (t !== null && (best === null || t < best)) best = t;
  }
  return best;
}

/** The content-space bottom of the lowest text line or control a fold at `fold` cuts, or null. */
function lastCutBottom(root: Element, fold: number, origin: number): number | null {
  let best: number | null = null;
  for (const el of root.children) {
    const r = el.getBoundingClientRect();
    if (r.height === 0 || r.width === 0) continue;
    const top = r.top - origin;
    const bottom = r.bottom - origin;
    if (bottom <= fold + 0.5 || top >= fold - 0.5) continue;
    const atomic = el.matches(CONTROL) || hasOwnText(el);
    const b = atomic ? bottom : lastCutBottom(el, fold, origin);
    if (b !== null && (best === null || b > best)) best = b;
  }
  return best;
}

/** The margin a block leaves under its box: its own or the one collapsing out of its last child. */
function marginUnder(el: Element): number {
  const cs = getComputedStyle(el);
  const own = parseFloat(cs.marginBottom) || 0;
  const open =
    cs.display === 'block' && !parseFloat(cs.paddingBottom) && !parseFloat(cs.borderBottomWidth);
  return open && el.lastElementChild ? Math.max(own, marginUnder(el.lastElementChild)) : own;
}

const TEXT_FIELD = 'input:not([type="radio"], [type="checkbox"]), textarea';

/** Where the view's content ends, with the scroll area's own padding; null when it is not settled. */
function contentEnd(body: HTMLElement, origin: number): number | null {
  const field = document.activeElement;
  if (body.querySelector('.loading') || (field?.matches(TEXT_FIELD) && body.contains(field)))
    return null;
  let end = 0;
  for (const el of body.children) {
    const r = el.getBoundingClientRect();
    if (r.height === 0 || /absolute|fixed/.test(getComputedStyle(el).position)) continue;
    end = Math.max(end, r.bottom - origin + marginUnder(el));
  }
  return end ? end + (parseFloat(getComputedStyle(body).paddingBottom) || 0) : null;
}

/** Half and peek closer than this are one snap: half then moves down past what it cut instead. */
const MIN_SNAP_GAP = 40;
/** Share of the screen height kept above a sheet that `[data-peek-more]` lengthens. */
const MAP_AT_REST = 0.7;

/**
 * Peek and half for the open view, in px of sheet content above the bar. Peek: the handle plus the
 * view's header block, the last `[data-peek-end]` (a view marks it), else its `ViewHeader`, else its
 * first block; half: the nominal 50 % moved up to the first line or control it would cut, or down
 * past it when moving up would bring it within `MIN_SNAP_GAP` of the peek, and down to the end of
 * the view's `[data-half-end]` when it has one. A view with `[data-peek-all]` (Favoritos) whose
 * content fits under the nominal half rests with all of it shown, and `[data-peek-more]` (a bus)
 * lengthens the peek to its own end where that still leaves the map `MAP_AT_REST`. Both are
 * then checked against the content so no line is cut, whatever the view marked.
 */
function measureSnaps(
  sheet: HTMLElement,
  body: HTMLElement,
): { peek: number; half: number | null; content: number | null } {
  // A snap h is measured from the sheet's top edge; the body starts below the handle and the top
  // border, and ends above the bottom border: it shows content up to h - offset.
  const bodyTop = body.getBoundingClientRect().top;
  const offset =
    bodyTop -
    sheet.getBoundingClientRect().top +
    (parseFloat(getComputedStyle(sheet).borderBottomWidth) || 0);
  const origin = bodyTop - body.scrollTop;
  const marks = body.querySelectorAll<HTMLElement>('[data-peek-end]');
  const end =
    marks[marks.length - 1] ??
    body.querySelector<HTMLElement>('.view-head') ??
    (body.firstElementChild as HTMLElement | null);
  let fold = 0;
  if (end) {
    const r = end.getBoundingClientRect();
    fold = r.bottom - origin + (parseFloat(getComputedStyle(end).marginBottom) || 0);
  }
  const more = body.querySelector<HTMLElement>('[data-peek-more]');
  if (more) {
    const bottom = more.getBoundingClientRect().bottom - origin;
    if (offset + bottom + navSpacePx.peek() <= viewportH.peek() * (1 - MAP_AT_REST)) fold = bottom;
  }
  const nominal = nominalHalfPx() - offset;
  // A header block taller than half the screen: the peek stops at half, on a content boundary.
  if (fold > nominal) fold = nominal;
  fold = firstCut(body, fold, origin) ?? fold;
  let halfFold = firstCut(body, nominal, origin) ?? nominal;
  // Moved up into the peek (a tall control near the fold on a short screen): take the next content
  // boundary below, from the nominal half or from MIN_SNAP_GAP under the peek, whichever is lower.
  if (halfFold < fold + MIN_SNAP_GAP) {
    halfFold = Math.max(nominal, fold + MIN_SNAP_GAP);
    for (let i = 0; i < 4; i++) {
      const b = lastCutBottom(body, halfFold, origin);
      if (b === null) break;
      halfFold = Math.ceil(b);
    }
  }
  // The view's first answer (a stop's first arrival) shows whole at half, if it fits under full.
  const answer = body.querySelector<HTMLElement>('[data-half-end]');
  if (answer) {
    const bottom = Math.ceil(answer.getBoundingClientRect().bottom - origin);
    if (offset + bottom <= roomPx()) halfFold = Math.max(halfFold, bottom);
  }
  const bottom = contentEnd(body, origin);
  if (bottom !== null && bottom <= nominal && body.querySelector('[data-peek-all]')) fold = bottom;
  return {
    peek: Math.ceil(offset + fold),
    half: Math.floor(offset + halfFold),
    content: bottom === null ? null : Math.ceil(offset + bottom),
  };
}

/** Keeps `measuredPeek` and `measuredHalf` on the open view's content (phone sheet only). */
function useMeasuredSnaps(ref: { current: HTMLElement | null }): void {
  useEffect(() => {
    const sheet = ref.current;
    const body = sheet?.querySelector<HTMLElement>('.panel-body');
    if (!sheet || !body) return;
    let raf = 0;
    // Blocks of the view reflow without a DOM change (fonts, "Tamanho do texto"): watch each once.
    const watched = new WeakSet<Element>();
    const watch = () => {
      for (const el of body.children)
        if (!watched.has(el)) {
          watched.add(el);
          ro?.observe(el);
        }
    };
    const measure = () => {
      raf = 0;
      watch();
      const m = measureSnaps(sheet, body);
      // Sub-pixel jitter never moves the sheet.
      if (Math.abs((measuredPeek.peek() ?? 0) - m.peek) >= 1) measuredPeek.value = m.peek;
      if (m.half !== null && Math.abs((measuredHalf.peek() ?? 0) - m.half) >= 1)
        measuredHalf.value = m.half;
      if (m.content !== measuredContent.peek()) measuredContent.value = m.content;
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    // Content changes (a view opening, data arriving, a notice), reflow (fonts, text size, width).
    const mo = new MutationObserver(schedule);
    mo.observe(body, { childList: true, subtree: true, characterData: true });
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
    ro?.observe(body);
    document.fonts?.addEventListener?.('loadingdone', schedule);
    addEventListener('resize', schedule, { passive: true });
    // Leaving a field may be a press on a row: the sheet moves only after that press has landed.
    let blurred: ReturnType<typeof setTimeout> | undefined;
    const onFocusOut = () => {
      clearTimeout(blurred);
      blurred = setTimeout(schedule, 300);
    };
    body.addEventListener('focusin', schedule);
    body.addEventListener('focusout', onFocusOut);
    schedule();
    return () => {
      cancelAnimationFrame(raf);
      mo.disconnect();
      ro?.disconnect();
      document.fonts?.removeEventListener?.('loadingdone', schedule);
      removeEventListener('resize', schedule);
      clearTimeout(blurred);
      body.removeEventListener('focusin', schedule);
      body.removeEventListener('focusout', onFocusOut);
      measuredContent.value = null;
      measuredPeek.value = null;
      measuredHalf.value = null;
    };
  }, []);
}

// ------------------------------------------------------------------ panel

export function Panel({ children, nav }: { children: ComponentChildren; nav: ComponentChildren }) {
  if (isWide.value) {
    return (
      <div class="panel side">
        {nav}
        <main class="panel-body" id="painel" tabIndex={-1} aria-label="Painel">
          {children}
        </main>
      </div>
    );
  }
  return <Sheet>{children}</Sheet>;
}

interface Drag {
  id: number;
  y0: number;
  off0: number;
  lastY: number;
  lastT: number;
  /** Velocity of the last move sample, px/ms (positive = down). */
  v: number;
  moved: boolean;
}

function Sheet({ children }: { children: ComponentChildren }) {
  const snap = sheetSnap.value;
  const vh = viewportH.value;
  const height = sheetHeightPx.value;
  const nav = navSpacePx.value;
  // Visible sheet = content above the bar + the bar's own band, which the sheet runs under.
  const shown = (s: Snap) => snapPx(s, vh) + nav;
  const offset = height - shown(snap);

  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const live = useRef(offset); // translateY on screen now
  const committed = useRef(offset); // translateY of the current snap
  const anim = useRef(0);
  const springTarget = useRef<number | null>(null);
  const suppressClick = useRef(false);
  committed.current = offset;
  useMeasuredSnaps(ref);

  /** Every write of the sheet's position: the sheet and the map controls move together. */
  const setOffset = (px: number, animate: boolean) => {
    const el = ref.current;
    if (!el) return;
    const y = Math.max(-OVERSCAN, px);
    const transition = animate && !reducedMotion.peek() ? '' : 'none'; // '' = the stylesheet's
    live.current = y;
    el.style.transition = transition;
    el.style.transform = `translateY(${y}px)`;
    controls.lift = Math.max(0, height - y - nav);
    controls.transition = transition;
    paintControls();
  };

  const stopSpring = () => {
    cancelAnimationFrame(anim.current);
    anim.current = 0;
    springTarget.current = null;
  };

  /** Drag release only: a spring seeded with the finger's velocity. Taps and keys use CSS. */
  const springTo = (target: number, v0: number) => {
    stopSpring();
    if (reducedMotion.peek()) return setOffset(target, false);
    springTarget.current = target;
    let s: SpringState = { x: live.current - target, v: v0 };
    let t = performance.now();
    const step = (now: number) => {
      s = springStep(s, now - t);
      t = now;
      if (springSettled(s)) {
        stopSpring();
        // The snap may have changed while springing (a view opened): finish there.
        setOffset(committed.current, committed.current !== target);
        return;
      }
      setOffset(target + s.x, false);
      anim.current = requestAnimationFrame(step);
    };
    anim.current = requestAnimationFrame(step);
  };

  // Snap changes from taps, keys and views: the stylesheet transition (none on first paint).
  const painted = useRef(false);
  useLayoutEffect(() => {
    if (drag.current) return; // the finger owns the position; release picks the snap
    if (anim.current && springTarget.current === offset) return; // the release spring is heading here
    stopSpring();
    setOffset(offset, painted.current);
    painted.current = true;
  }, [offset]);

  // One end path for every interruption: cancel, lost capture, window blur.
  const abort = useRef<() => void>(() => {});
  useEffect(() => {
    const onBlur = () => abort.current();
    addEventListener('blur', onBlur);
    return () => {
      removeEventListener('blur', onBlur);
      cancelAnimationFrame(anim.current);
    };
  }, []);
  // setOffset closes over this render's geometry; keep the abort path on the latest one.
  abort.current = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    sheetOverCard.value = false;
    try {
      ref.current?.querySelector('.sheet-grab')?.releasePointerCapture(d.id);
    } catch {
      /* capture already gone */
    }
    if (d.moved) setOffset(committed.current, true);
  };

  const onDown = (e: PointerEvent) => {
    if (e.button !== 0 || drag.current) return; // a second finger never takes over
    const el = ref.current;
    if (!el) return;
    // Start from where the sheet is on screen, mid-spring or mid-transition alike.
    stopSpring();
    const m = getComputedStyle(el).transform;
    const from = m && m !== 'none' ? new DOMMatrixReadOnly(m).m42 : live.current;
    setOffset(from, false);
    drag.current = {
      id: e.pointerId,
      y0: e.clientY,
      off0: from,
      lastY: e.clientY,
      lastT: e.timeStamp,
      v: 0,
      moved: false,
    };
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* synthetic or already-released pointer: the handlers still track it */
    }
  };
  const onMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    if (e.pointerType === 'mouse' && e.buttons === 0) return abort.current(); // released outside
    const dy = e.clientY - d.y0;
    if (!d.moved && Math.abs(dy) < DRAG_SLOP) return;
    d.moved = true;
    d.v = sampleVelocity(e.clientY, d.lastY, e.timeStamp, d.lastT);
    d.lastY = e.clientY;
    d.lastT = e.timeStamp;
    const min = height - shown('full');
    const max = height - shown('peek');
    setOffset(clampRubber(d.off0 + dy, min, max, height), false);
    sheetOverCard.value =
      mapCardFolds.peek() && live.current < sheetTopGap(mapCardPx.peek()) - SHEET_TOP_GAP;
  };
  const onUp = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    drag.current = null;
    if (!d.moved) return; // a tap: the click cycles the snap
    suppressClick.current = true;
    setTimeout(() => (suppressClick.current = false), 0);
    const v = releaseVelocity(d.v, e.timeStamp - d.lastT);
    const landing = height - project(live.current, v); // visible height where the flick would rest
    const best = nearest(
      landing,
      ORDER.map((s) => ({ key: s, at: shown(s) })),
    );
    springTo(height - shown(best), v);
    sheetSnap.value = best;
    sheetOverCard.value = false;
  };
  const onClick = () => {
    // A drag ends with a click on the handle; only plain taps cycle the snap.
    if (suppressClick.current) return;
    const i = ORDER.indexOf(snap);
    const next = [1, 2].map((d) => ORDER[(i + d) % ORDER.length]!);
    // A short view has equal snaps: a tap goes to the next one that moves the sheet.
    sheetSnap.value = next.find((s) => shown(s) !== shown(snap)) ?? next[0]!;
  };
  const onKey = (e: KeyboardEvent) => {
    const i = ORDER.indexOf(snap);
    if (e.key === 'ArrowUp' && i < 2) sheetSnap.value = ORDER[i + 1]!;
    else if (e.key === 'ArrowDown' && i > 0) sheetSnap.value = ORDER[i - 1]!;
    else return;
    e.preventDefault();
  };

  return (
    <div
      ref={ref}
      class="panel sheet"
      style={{ height: `${height + OVERSCAN}px`, bottom: `${-OVERSCAN}px` }}
    >
      <div
        class="sheet-grab"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={() => abort.current()}
        onLostPointerCapture={() => abort.current()}
      >
        <button
          type="button"
          class="grabber"
          aria-label={`Painel ${SNAP_LABEL[snap]}. Toque para alternar o tamanho.`}
          onClick={onClick}
          onKeyDown={onKey}
        >
          <span aria-hidden="true" />
        </button>
      </div>
      {/* The scroll area ends above the bar, so nothing has to paint over the rows behind it. */}
      <main
        class="panel-body"
        id="painel"
        tabIndex={-1}
        aria-label="Painel"
        style={{ marginBottom: `${offset + nav + OVERSCAN}px` }}
      >
        {children}
      </main>
    </div>
  );
}
