import type { ComponentChildren } from 'preact';

export interface P {
  size?: number;
  /**
   * Stroke width in rendered pixels (app.css sets non-scaling strokes), matched
   * to the text beside the icon: 1.5 next to 400, 2 next to 500 and 600.
   */
  stroke?: number;
}

export function Svg({ size = 24, stroke = 2, children }: P & { children: ComponentChildren }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width={stroke}
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export const IconBack = (p: P) => (
  <Svg {...p}>
    <path d="M15 18l-6-6 6-6" />
  </Svg>
);
export const IconClose = (p: P) => (
  <Svg {...p}>
    <path d="M18 6L6 18M6 6l12 12" />
  </Svg>
);
export const IconSearch = (p: P) => (
  <Svg {...p}>
    <circle cx="11" cy="11" r="7" />
    <path d="M20 20l-3.5-3.5" />
  </Svg>
);
export const IconStar = ({ filled, ...p }: P & { filled?: boolean }) => (
  <Svg {...p}>
    <path
      d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z"
      fill={filled ? 'currentColor' : 'none'}
    />
  </Svg>
);
export const IconLocate = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
  </Svg>
);
export const IconSun = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
  </Svg>
);
export const IconMoon = (p: P) => (
  <Svg {...p}>
    <path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z" />
  </Svg>
);
export const IconBus = (p: P) => (
  <Svg {...p}>
    <rect x="4" y="3" width="16" height="15" rx="2" />
    <path d="M4 11h16M8 18v3M16 18v3" />
    <circle cx="8" cy="14.5" r=".5" fill="currentColor" />
    <circle cx="16" cy="14.5" r=".5" fill="currentColor" />
  </Svg>
);
/** Outline by default; filled for the active tab. */
export const IconStop = ({ filled, ...p }: P & { filled?: boolean }) => (
  <Svg {...p}>
    <path
      d="M12 21s-6-5.3-6-11a6 6 0 0 1 12 0c0 5.7-6 11-6 11z"
      fill={filled ? 'currentColor' : 'none'}
    />
    <circle cx="12" cy="10" r="2" fill={filled ? 'var(--color-bg-surface)' : 'none'} />
  </Svg>
);
export const IconPeople = (p: P) => (
  <Svg {...p}>
    <circle cx="9" cy="8" r="3" />
    <path d="M3 20a6 6 0 0 1 12 0M16 4a3 3 0 0 1 0 6M21 20a6 6 0 0 0-4-5.6" />
  </Svg>
);
export const IconSwap = (p: P) => (
  <Svg {...p}>
    <path d="M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7" />
  </Svg>
);
export const IconChevron = (p: P) => (
  <Svg {...p}>
    <path d="M9 6l6 6-6 6" />
  </Svg>
);
/** Outline by default; filled for the active tab. */
export const IconHome = ({ filled, ...p }: P & { filled?: boolean }) => (
  <Svg {...p}>
    <path d="M4 10.5L12 4l8 6.5V20H14.5v-5.5h-5V20H4z" fill={filled ? 'currentColor' : 'none'} />
  </Svg>
);
export const IconPlus = (p: P) => (
  <Svg {...p}>
    <path d="M12 5v14M5 12h14" />
  </Svg>
);
export const IconMinus = (p: P) => (
  <Svg {...p}>
    <path d="M5 12h14" />
  </Svg>
);
/** Recentre on the selection: a frame with a centre point. */
export const IconFrame = (p: P) => (
  <Svg {...p}>
    <path d="M4 9V5h4M16 5h4v4M20 15v4h-4M8 19H4v-4" />
    <circle cx="12" cy="12" r="2.5" />
  </Svg>
);
/** Direction cue for IDA: straight ahead. */
export const IconArrowRight = (p: P) => (
  <Svg {...p}>
    <path d="M4 12h15M13 6l6 6-6 6" />
  </Svg>
);
/** Direction cue for VOLTA: the return trip. */
export const IconReturn = (p: P) => (
  <Svg {...p}>
    <path d="M9 14l-5-5 5-5" />
    <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
  </Svg>
);
/** Direction cue for a circular line. */
export const IconLoop = (p: P) => (
  <Svg {...p}>
    <path d="M20 12a8 8 0 1 1-2.3-5.6" />
    <path d="M20 4v4.5h-4.5" />
  </Svg>
);
/** A place from the index (search rows, "Ir para"). */
export const IconPlace = (p: P) => (
  <Svg {...p}>
    <path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" />
    <circle cx="12" cy="9.5" r="2.5" />
  </Svg>
);
/** The rider's destination; filled for the active "Ir para" tab. */
export const IconFlag = ({ filled, ...p }: P & { filled?: boolean }) => (
  <Svg {...p}>
    <path d="M6.5 21V4" />
    <path d="M6.5 4h11l-2 4 2 4h-11" fill={filled ? 'currentColor' : 'none'} />
  </Svg>
);
/** Linhas tab: a list; filled (solid bullets and bars) when active. */
export const IconList = ({ filled, ...p }: P & { filled?: boolean }) => (
  <Svg {...p}>
    <path d="M9 6h11M9 12h11M9 18h11" stroke-width={filled ? 3 : undefined} />
    <circle cx="4.5" cy="6" r="1" fill="currentColor" />
    <circle cx="4.5" cy="12" r="1" fill="currentColor" />
    <circle cx="4.5" cy="18" r="1" fill="currentColor" />
  </Svg>
);
/** Ajustes tab: two sliders; the knobs filled when active. */
export const IconSliders = ({ filled, ...p }: P & { filled?: boolean }) => (
  <Svg {...p}>
    <path d="M4 7h16M4 17h16" />
    <circle cx="9" cy="7" r="2.5" fill={filled ? 'currentColor' : 'var(--color-bg-surface)'} />
    <circle cx="15" cy="17" r="2.5" fill={filled ? 'currentColor' : 'var(--color-bg-surface)'} />
  </Svg>
);
