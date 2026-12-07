/** D1 over node:sqlite, with the collector's real migration: same SQL, transactions and types. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { D1, D1Result, D1Statement } from '../../coletor/banco';
import { ROOT } from '../eval/aprendizado/rede';

type Value = string | number | null | Uint8Array;

class Statement implements D1Statement {
  private readonly db: DatabaseSync;
  private readonly sql: string;
  private readonly values: Value[];
  constructor(db: DatabaseSync, sql: string, values: Value[] = []) {
    this.db = db;
    this.sql = sql;
    this.values = values;
  }
  bind(...values: Value[]): D1Statement {
    return new Statement(this.db, this.sql, values);
  }
  run(): D1Result {
    const statement = this.db.prepare(this.sql);
    if (!this.sql.startsWith('SELECT'))
      return { results: [], meta: { changes: Number(statement.run(...this.values).changes) } };
    // D1 gives a BLOB back as an array of bytes.
    const results = statement
      .all(...this.values)
      .map((row) =>
        Object.fromEntries(
          Object.entries(row).map(([k, v]) => [k, v instanceof Uint8Array ? Array.from(v) : v]),
        ),
      );
    return { results, meta: { changes: 0 } };
  }
  all(): Promise<D1Result> {
    return Promise.resolve(this.run());
  }
}

export function localD1(): D1 {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(resolve(ROOT, 'coletor/migrations/0001_inicio.sql'), 'utf8'));
  return {
    prepare: (sql) => new Statement(db, sql),
    batch(statements) {
      db.exec('BEGIN');
      try {
        const results = statements.map((s) => (s as Statement).run());
        db.exec('COMMIT');
        return Promise.resolve(results);
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
}
