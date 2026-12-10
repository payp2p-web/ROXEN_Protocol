import fs from 'fs';
import { DatabaseSync } from 'node:sqlite';
import path from 'path';
import type { D1Database, D1PreparedStatement, D1Result } from './types';

type SqlParam = string | number | bigint | Uint8Array | null;

function normalizeParam(val: unknown): SqlParam {
  if (val === undefined || val === null) return null;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (
    typeof val === 'string' ||
    typeof val === 'number' ||
    typeof val === 'bigint' ||
    val instanceof Uint8Array
  ) {
    return val;
  }
  return String(val);
}

class LocalD1PreparedStatement implements D1PreparedStatement {
  private readonly db: DatabaseSync;
  private readonly query: string;
  private readonly params: SqlParam[];

  constructor(db: DatabaseSync, query: string, params: SqlParam[] = []) {
    this.db = db;
    this.query = query;
    this.params = params;
  }

  bind(...values: unknown[]): D1PreparedStatement {
    return new LocalD1PreparedStatement(
      this.db,
      this.query,
      values.map(normalizeParam),
    );
  }

  async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
    const stmt = this.db.prepare(this.query);
    const row = stmt.get(...this.params) as Record<string, unknown> | undefined;
    if (!row) return null;
    if (colName) {
      return (row[colName] as T) ?? null;
    }
    return { ...row } as T;
  }

  async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    const stmt = this.db.prepare(this.query);
    const res = stmt.run(...this.params);
    return {
      results: [],
      success: true,
      meta: {
        changes: Number(res.changes || 0),
        last_row_id: Number(res.lastInsertRowid || 0),
      },
    };
  }

  async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    const stmt = this.db.prepare(this.query);
    const rows = stmt.all(...this.params) as Array<Record<string, unknown>>;
    return {
      results: rows.map((r) => ({ ...r }) as T),
      success: true,
      meta: { changes: 0 },
    };
  }
}

export class LocalSqliteD1 implements D1Database {
  public readonly rawDb: DatabaseSync;

  constructor(dbPath = ':memory:') {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.rawDb = new DatabaseSync(dbPath);
    this.rawDb.exec('PRAGMA foreign_keys = ON;');
  }

  prepare(query: string): D1PreparedStatement {
    return new LocalD1PreparedStatement(this.rawDb, query);
  }

  async batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
    const results: D1Result<T>[] = [];
    this.rawDb.exec('BEGIN');
    try {
      for (const s of statements) {
        results.push(await s.run<T>());
      }
      this.rawDb.exec('COMMIT');
    } catch (err) {
      this.rawDb.exec('ROLLBACK');
      throw err;
    }
    return results;
  }

  async exec(query: string): Promise<void> {
    this.rawDb.exec(query);
  }
}

export async function createLocalD1Database(
  dbFilePath = ':memory:',
  migrationsDirOrFile = path.resolve(process.cwd(), 'd1/migrations'),
): Promise<LocalSqliteD1> {
  const d1 = new LocalSqliteD1(dbFilePath);
  const stat = fs.statSync(migrationsDirOrFile);
  if (stat.isDirectory()) {
    const files = fs
      .readdirSync(migrationsDirOrFile)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    for (const file of files) {
      const sql = fs.readFileSync(path.join(migrationsDirOrFile, file), 'utf8');
      await d1.exec(sql);
    }
  } else {
    const sql = fs.readFileSync(migrationsDirOrFile, 'utf8');
    await d1.exec(sql);
  }
  return d1;
}
