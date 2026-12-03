import "server-only";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";

export type Query = <T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<T[]>;

const DATE_OID = 1082;
pg.types.setTypeParser(DATE_OID, (value) => value);

interface DbStore {
  pool?: pg.Pool;
  local?: Promise<PGlite>;
}

// Route handlers can be bundled separately in development; one store per process keeps
// them on the same connection pool (and the same in-memory database when running locally).
const globalStore = globalThis as typeof globalThis & { __followthruDb?: DbStore };
const store: DbStore = (globalStore.__followthruDb ??= {});

function databaseUrl(): string {
  return process.env.DATABASE_URL?.trim() ?? "";
}

function pool(): pg.Pool {
  store.pool ??= new pg.Pool({ connectionString: databaseUrl(), max: 5 });
  return store.pool;
}

function local(): Promise<PGlite> {
  store.local ??= startLocal().catch((error: unknown) => {
    store.local = undefined;
    throw error;
  });
  return store.local;
}

async function startLocal(): Promise<PGlite> {
  const db = new PGlite({ parsers: { [DATE_OID]: (value: string) => value } });
  const dir = path.join(process.cwd(), "migrations");
  const files = (await readdir(dir).catch(() => [])).filter((f) => f.endsWith(".sql")).sort();
  for (const file of files) {
    await db.exec(await readFile(path.join(dir, file), "utf8"));
  }
  return db;
}

export async function sql<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  if (databaseUrl() !== "") {
    return (await pool().query(text, params)).rows as T[];
  }
  return (await (await local()).query<T>(text, params)).rows;
}

export async function transaction<T>(fn: (query: Query) => Promise<T>): Promise<T> {
  if (databaseUrl() !== "") {
    const client = await pool().connect();
    try {
      await client.query("begin");
      const result = await fn(async <R,>(text: string, params: unknown[] = []) => {
        return (await client.query(text, params)).rows as R[];
      });
      await client.query("commit");
      return result;
    } catch (error) {
      await client.query("rollback").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
  const db = await local();
  return db.transaction(async (tx) =>
    fn(async <R,>(text: string, params: unknown[] = []) => (await tx.query<R>(text, params)).rows),
  );
}

export function iso(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString();
  return new Date(String(value)).toISOString();
}
