import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testNet } from './testNet';

vi.mock('./deps', () => ({ usingFakes: false }));

/** A minimal browser history: entries, push/replace, and Back that fires `popstate`. */
function fakeBrowser(startUrl: string) {
  const entries: { state: unknown; url: string }[] = [{ state: null, url: startUrl }];
  let i = 0;
  const listeners: ((e: unknown) => void)[] = [];
  const url = () => new URL(entries[i]!.url, 'https://parada.test');
  const location = {
    get pathname() {
      return url().pathname;
    },
    get search() {
      return url().search;
    },
    get hash() {
      return url().hash;
    },
  };
  const history = {
    get state() {
      return entries[i]!.state;
    },
    pushState(state: unknown, _: string, u: string) {
      entries.splice(i + 1);
      entries.push({ state, url: u });
      i++;
    },
    replaceState(state: unknown, _: string, u: string) {
      entries[i] = { state, url: u };
    },
    back() {
      if (i === 0) return;
      i--;
      for (const l of listeners) l({ type: 'popstate' });
    },
  };
  vi.stubGlobal('location', location);
  vi.stubGlobal('history', history);
  vi.stubGlobal('addEventListener', (type: string, l: (e: unknown) => void) => {
    if (type === 'popstate') listeners.push(l);
  });
  return { url: () => location.pathname + location.search, length: () => entries.length };
}

async function boot(startUrl: string) {
  vi.resetModules();
  const b = fakeBrowser(startUrl);
  const r = await import('./router');
  r.startRouter();
  return { ...b, r };
}

describe('router URL state', () => {
  beforeEach(() => vi.unstubAllGlobals());

  it('keeps the existing view links working', async () => {
    const { r, url } = await boot('/?ponto=42');
    expect(r.route.value).toEqual({ view: 'stop', stopId: '42' });
    expect(url()).toBe('/?ponto=42');
    r.navigate({ view: 'vehicle', vehicleId: 'a1' });
    expect(url()).toBe('/?veiculo=a1');
    const net = testNet();
    const line = await boot(`/?linha=${net.lines[0]!.id}`);
    line.r.setRouterNetwork(net);
    expect(line.r.route.value).toEqual({ view: 'line', lineId: net.lines[0]!.id });
  });

  it('tells the UI how a view was reached and what to refocus on Back', async () => {
    const { r } = await boot('/');
    expect(r.lastNav.value.kind).toBe('init');
    r.setFocusCapture(() => 'a[href="/?ponto=9"]');
    r.navigate({ view: 'stop', stopId: '9' });
    expect(r.lastNav.value).toEqual({ kind: 'push', restore: null });
    r.setFocusCapture(() => null);
    r.navigate({ view: 'line', lineId: 'L1' });
    history.back();
    expect(r.lastNav.value).toEqual({ kind: 'pop', restore: null });
    history.back();
    expect(r.lastNav.value).toEqual({ kind: 'pop', restore: 'a[href="/?ponto=9"]' });
  });
});
