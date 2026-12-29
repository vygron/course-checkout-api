import { mkdirSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { resolve } from "node:path";
import { bumps } from "./seed/bumps.ts";
import { products, spiritualIds } from "./seed/products.ts";
import { descriptions, testimonials } from "./seed/content.ts";
import { schema } from "./schema.ts";

type Param = string | number | boolean | null | Uint8Array;
type Db = { run(text: string, params?: Param[]): Promise<unknown[]>; script(text: string): Promise<unknown> };

// Kept on globalThis so hot reloads don't open the database twice
const store = globalThis as unknown as { shopDb?: Promise<Db>; shopSchema?: string; shopLock?: Server };

/**
 * The local database breaks when two programs open it at the same time. Each one holds a port that belongs
 * to the folder; the system frees it when the program stops, however it stops.
 */
async function lockFolder(dir: string) {
  if (store.shopLock) return;
  const port = 20_000 + [...resolve(dir).toLowerCase()].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) % 20_000, 7);
  store.shopLock = await new Promise<Server>((done, fail) => {
    const server = createServer().once("error", () => fail(new Error(`The local database is already open in another program (port ${port} is taken). Stop the other "npm run dev" of the checkout first.`)));
    server.listen({ port, host: "127.0.0.1", exclusive: true }, () => done(server.unref()));
  });
}

async function connect(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  let db: Db;
  if (url) {
    const { default: postgres } = await import("postgres");
    // prepare: false is required by transaction poolers, such as Neon's and Supabase's
    const sql = postgres(url, { prepare: false, max: 5, onnotice: () => {} });
    db = { run: (text, params = []) => sql.unsafe(text, params as never[]), script: (text) => sql.unsafe(text) };
  } else {
    if (process.env.VERCEL) throw new Error("DATABASE_URL is not set. Add the Postgres connection string to this deployment.");
    const { PGlite } = await import("@electric-sql/pglite");
    const dir = process.env.LOCAL_DB_DIR ?? ".data/db";
    if (!dir.startsWith("memory://")) {
      await lockFolder(dir);
      mkdirSync(dir, { recursive: true });
    }
    const lite = await PGlite.create(dir);
    db = { run: async (text, params = []) => (await lite.query(text, params)).rows, script: (text) => lite.exec(text) };
  }
  await db.script(schema);
  await seed(db);
  await addCategories(db);
  return db;
}

/** Fills a brand-new database once. Later edits and deletions are never overwritten. */
async function seed(db: Db) {
  const first = await db.run("insert into shop.settings values ('seeded', 'yes') on conflict do nothing returning key");
  if (!first.length) return;
  const json = (x: unknown) => JSON.stringify(x);
  await db.run(
    `insert into shop.products (id, brand, name, description, format, price, regular_price, image, includes)
     select id, brand, name, description, format, price, regular_price, image, includes
     from json_to_recordset($1::text::json) as x(id text, brand text, name text, description text, format text, price int, regular_price int, image text, includes text)`,
    [json(products.map((p) => ({ ...p, regular_price: p.regularPrice, description: descriptions[p.id], includes: p.includes?.join(",") ?? "" })))],
  );
  await db.run(
    `insert into shop.bumps (id, offer, price, show_with, title, text)
     select id, offer, price, show_with, title, text
     from json_to_recordset($1::text::json) as x(id text, offer text, price int, show_with text, title text, text text)`,
    [json(bumps.map((b) => ({ ...b, show_with: b.showWith.join(",") })))],
  );
  await db.run(
    `insert into shop.testimonials (brand, text, author, context, image)
     select brand, text, coalesce(author, ''), coalesce(context, ''), coalesce(image, '')
     from json_to_recordset($1::text::json) as x(brand text, text text, author text, context text, image text)`,
    [json(testimonials)],
  );
}

/** Databases made before categories existed get them once. */
async function addCategories(db: Db) {
  const first = await db.run("insert into shop.settings values ('categories_added', 'yes') on conflict do nothing returning key");
  if (!first.length) return;
  await db.run("update shop.products set category = case when format = 'Digital kit' then 'language' when id = any(string_to_array($1, ',')) then 'spiritual' else 'wellbeing' end where brand = 'siddhi' and category = ''", [spiritualIds.join(",")]);
}

/** Runs one SQL statement. Always pass values as $1, $2…, never inside the text. */
export async function query<Row = Record<string, unknown>>(text: string, params?: Param[]): Promise<Row[]> {
  // After a hot reload with new tables, the open database gets them without a restart
  if (store.shopDb && store.shopSchema !== schema) store.shopDb = store.shopDb.then(async (db) => { await db.script(schema); return db; });
  store.shopSchema = schema;
  store.shopDb ??= connect().catch((error) => {
    store.shopDb = undefined;
    throw error;
  });
  return (await (await store.shopDb).run(text, params)) as Row[];
}
