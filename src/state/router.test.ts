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
    expect(line.r.route.value).toEqual({ view: 'home' }); // waits for the network…
    line.r.setRouterNetwork(net);
    expect(line.r.route.value).toEqual({ view: 'line', lineId: net.lines[0]!.id }); // …then opens
  });

  it('round-trips ?busca=: a link opens search with its text, typing replaces the entry', async () => {
    const { r, url, length } = await boot('/?busca=407');
    expect(r.route.value).toEqual({ view: 'search' });
    expect(r.searchQuery.value).toBe('407');
    expect(length()).toBe(2); // home underneath, so Back stays in the app

    r.searchQuery.value = '4071';
    expect(url()).toBe('/?busca=4071');
    expect(length()).toBe(2); // replaced, not pushed

    r.navigate({ view: 'line', lineId: 'L1' });
    r.searchQuery.value = ''; // the in-memory text is lost (a reload, another tab)…
    history.back();
    expect(r.route.value).toEqual({ view: 'search' });
    expect(r.searchQuery.value).toBe('4071'); // …and comes back from the URL
  });

  it('round-trips ?aba= for the Perto and Favoritos tabs', async () => {
    const { r, url } = await boot('/?aba=favoritos');
    expect(r.route.value).toEqual({ view: 'favs' });
    r.navigate({ view: 'near' }, { replace: true });
    expect(url()).toBe('/?aba=perto');
    r.navigate({ view: 'search' });
    expect(url()).toBe('/?busca=');
    r.navigate({ view: 'home' });
    expect(url()).toBe('/');
    expect((await boot('/?aba=perto')).r.route.value).toEqual({ view: 'near' });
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
    expect(r.route.value).toEqual({ view: 'home' });
    expect(r.lastNav.value).toEqual({ kind: 'pop', restore: 'a[href="/?ponto=9"]' });
  });
});
