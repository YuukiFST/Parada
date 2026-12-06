import { describe, expect, it } from 'vitest';
import { mapPadding, NAV_SPACE, PANEL_WIDTH, snapPx, type Snap } from './layout';

// Regression (r2-slop-padrao F1, 2026-12-05): the selected stop, bus or line was framed under the
// side panel or the sheet. Every fit and follow centres in the padded area; it must be the part of
// the map the rider can see.
describe('map camera padding', () => {
  it('centres the selection right of the side panel and above the sheet at peek and half', () => {
    const wide = mapPadding({ wide: true, sheetPx: 0, navPx: NAV_SPACE, safeTop: 0 });
    const panelRight = 12 + PANEL_WIDTH; // left inset + --panel-w
    expect(wide.left).toBeGreaterThan(panelRight);
    expect((wide.left + 1280 - wide.right) / 2).toBeGreaterThan(panelRight);

    const vh = 844;
    // At 'full' the sheet covers the map (mapVisible is false), so only peek and half are framed.
    for (const snap of ['peek', 'half'] as Snap[]) {
      const sheetPx = snapPx(snap, vh, { top: 0, bottom: 0 });
      const p = mapPadding({ wide: false, sheetPx, navPx: NAV_SPACE, safeTop: 0 });
      const sheetTop = vh - NAV_SPACE - sheetPx;
      expect(vh - p.bottom).toBe(sheetTop);
      expect(p.top).toBeLessThan(sheetTop);
      expect(p.left + p.right).toBe(0);
    }
  });
});
