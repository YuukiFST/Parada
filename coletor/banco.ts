/** The part of the D1 API the collector uses (no @cloudflare/workers-types dependency). */
export interface D1Result {
  results: Record<string, unknown>[];
  meta: { changes: number };
}
export interface D1Statement {
  bind(...values: (string | number | null | Uint8Array)[]): D1Statement;
  all(): Promise<D1Result>;
}
export interface D1 {
  prepare(sql: string): D1Statement;
  /** One transaction. */
  batch(statements: D1Statement[]): Promise<D1Result[]>;
}

/**
 * Keys of the table `textos`. The app's Worker reads 1 and 2 (functions/api/ritmo.ts), 4
 * (worker/avisos.ts) and 5 (functions/api/memoria.ts).
 */
export const TEXT = { pace: 1, names: 2, trails: 3, lines: 4, memory: 5 } as const;

/** Service day of a UTC minute: it turns at 03:00 in Cuiabá (UTC−4, no daylight saving), 07:00 UTC. */
export const serviceDay = (minute: number): string =>
  new Date((minute - 7 * 60) * 60_000).toISOString().slice(0, 10);

/** What `TEXT.lines` holds: the last line each bus reported in the service day `dia`. */
export interface LastLines {
  dia: string;
  l: Record<string, string>;
}

export const readText = (db: D1, key: number): D1Statement =>
  db.prepare('SELECT texto FROM textos WHERE chave = ?').bind(key);

export const writeText = (db: D1, key: number, text: string): D1Statement =>
  db
    .prepare(
      'INSERT INTO textos (chave, texto) VALUES (?, ?) ON CONFLICT (chave) DO UPDATE SET texto = excluded.texto',
    )
    .bind(key, text);

export const textOf = (r: D1Result | undefined): string | null => {
  const text = r?.results[0]?.texto;
  return typeof text === 'string' ? text : null;
};
