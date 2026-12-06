import { effect } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import {
  isWide,
  navSpacePx,
  reducedMotion,
  sheetHeightPx,
  sheetSnap,
  snapPx,
  viewportH,
  type Snap,
} from '../state/layout';
import { route, type Route } from '../state/router';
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

/** Opening a detail view lifts a collapsed sheet so its content is visible. */
export function startSheetBehavior(): void {
  let last: Route['view'] = 'home'; // a view restored at startup also lifts the sheet
  effect(() => {
    const v = route.value.view;
    if (v === last) return;
    last = v;
    if (v === 'search' || v === 'favs' || v === 'choose') sheetSnap.value = 'full';
    else if (
      (v === 'line' || v === 'stop' || v === 'vehicle' || v === 'near' || v === 'trip') &&
      sheetSnap.peek() === 'peek'
    )
      sheetSnap.value = 'half';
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
  };
  const onClick = () => {
    // A drag ends with a click on the handle; only plain taps cycle the snap.
    if (suppressClick.current) return;
    const i = ORDER.indexOf(snap);
    sheetSnap.value = ORDER[(i + 1) % ORDER.length]!;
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
