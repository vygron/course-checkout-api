import { query } from "../db/client.ts";
import type { BrandId } from "../../config/brands.ts";
import type { OrderStatus } from "./orders.ts";

/**
 * Figures for the dashboard. Days and months follow Indian time, which never changes its clocks.
 * "Sales" is what was paid for products, after any coupon. Shipping is counted on its own, so the two websites always add up.
 */
const DAY = 86_400_000;
const INDIA = 5.5 * 3_600_000;
const OLDEST = "2020-01";

export type Site = BrandId | "";
type Span = { from: string; to: string }; // `to` is the first day after it
export type Range = Span & {
  key: string;
  title: string;
  by: "day" | "month";
  /** The time to compare with, or null for all time. */
  before: (Span & { title: string }) | null;
};
export type Bucket = { key: string; label: string; short: string; rainbow: number; siddhi: number; orders: number };
type Row = { day: string; brand: BrandId | null; revenue: number; orders: number };

const iso = (day: number) => new Date(day).toISOString().slice(0, 10);
const addDays = (day: string, n: number) => iso(Date.parse(day) + n * DAY);
/** First day of the month that is `n` months from this day's month. */
export const addMonths = (day: string, n: number) => iso(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1 + n, 1));
export const indianDay = (now = Date.now()) => iso(now + INDIA);

const format = (options: Intl.DateTimeFormatOptions) => {
  const formatter = new Intl.DateTimeFormat("en-IN", { ...options, timeZone: "UTC" });
  return (day: string) => formatter.format(Date.parse(day));
};
export const monthName = format({ month: "long", year: "numeric" });
const monthShort = format({ month: "short" });
const dayName = format({ day: "numeric", month: "long" });

/** Reads "2026-11", "year" or "all" from the page address. Anything else is this month. */
export function readRange(asked: string, today = indianDay()): Range {
  const tomorrow = addDays(today, 1), thisMonth = addMonths(today, 0);
  if (asked === "all") return { key: "all", title: "All time", by: "month", from: "1970-01-01", to: tomorrow, before: null };
  if (asked === "year") {
    const from = addMonths(today, -11);
    return { key: "year", title: "Last 12 months", by: "month", from, to: tomorrow, before: { from: addMonths(from, -12), to: from, title: "the 12 months before" } };
  }
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) && asked >= OLDEST && asked < today.slice(0, 7) ? `${asked}-01` : thisMonth;
  const last = addMonths(month, -1);
  if (month < thisMonth) return { key: month.slice(0, 7), title: monthName(month), by: "day", from: month, to: addMonths(month, 1), before: { from: last, to: month, title: monthName(last) } };
  // This month isn't over, so it is compared with the same days of last month
  const sameDay = addDays(last, Number(today.slice(8)));
  return { key: month.slice(0, 7), title: monthName(month), by: "day", from: month, to: addMonths(month, 1), before: { from: last, to: sameDay < month ? sameDay : month, title: "the same days last month" } };
}

/** One bucket per day or month, including the quiet ones. */
export function toBuckets(rows: Row[], { from, to, by }: Pick<Range, "from" | "to" | "by">, site: Site = ""): Bucket[] {
  const buckets = new Map<string, Bucket>();
  for (let day = by === "month" ? addMonths(from, 0) : from; day < to; day = by === "month" ? addMonths(day, 1) : addDays(day, 1)) {
    const key = by === "month" ? day.slice(0, 7) : day;
    buckets.set(key, { key, label: by === "month" ? monthName(day) : dayName(day), short: by === "month" ? monthShort(day) : String(Number(day.slice(8))), rainbow: 0, siddhi: 0, orders: 0 });
  }
  for (const row of rows) {
    const bucket = buckets.get(by === "month" ? row.day.slice(0, 7) : row.day);
    if (!bucket || row.day < from || row.day >= to) continue;
    // Rows without a brand count each order once, even one that holds products of both websites
    if (row.brand === (site || null)) bucket.orders += row.orders;
    if (row.brand && (!site || row.brand === site)) bucket[row.brand] += row.revenue;
  }
  return [...buckets.values()];
}

function totals(rows: Row[], span: Span, site: Site) {
  const all = toBuckets(rows, { ...span, by: "month" }, site);
  const sum = (of: "rainbow" | "siddhi" | "orders") => all.reduce((n, b) => n + b[of], 0);
  const revenue = sum("rainbow") + sum("siddhi"), orders = sum("orders");
  return { revenue, orders, average: orders ? Math.round(revenue / orders) : 0, rainbow: sum("rainbow"), siddhi: sum("siddhi") };
}

const indian = (column: string) => `to_char(${column} at time zone 'Asia/Kolkata', 'YYYY-MM-DD')`;

export type SoldProduct = { id: string; brand: BrandId; name: string; image: string; sold: number; revenue: number; bumps: number };

export const productSales = (status: OrderStatus, { from, to }: Span, site: Site = "") =>
  query<SoldProduct>(
    `select i.product_id as id, max(i.brand) as brand, coalesce(max(p.name), max(i.name)) as name, coalesce(max(p.image), '') as image,
       count(*)::int as sold, sum(i.price - i.discount)::int as revenue, (count(*) filter (where i.is_bump))::int as bumps
     from shop.order_items i join shop.orders o on o.id = i.order_id left join shop.products p on p.id = i.product_id
     where o.status = $1 and ${indian("o.created_at")} >= $2 and ${indian("o.created_at")} < $3 and ($4 = '' or i.brand = $4)
     group by i.product_id order by revenue desc, sold desc`,
    [status, from, to, site],
  );

/** `status` is "paid", or "demo" while the checkout is in demo mode. */
export async function salesReport(status: "paid" | "demo", range: Range, site: Site = "", today = indianDay()) {
  const within = (column: string) => `${indian(column)} >= $1 and ${indian(column)} < $2`;
  const ofSite = "($3 = '' or exists (select 1 from shop.order_items i where i.order_id = o.id and i.brand = $3))";
  const newAccounts = async (span: Span | null) =>
    span && (await query<{ n: number }>(`select count(*)::int as n from shop.customers where ${within("created_at")}`, [span.from, span.to]))[0].n;

  const [rows, products, accounts, accountsBefore, [extra]] = await Promise.all([
    query<Row>(
      `select ${indian("o.created_at")} as day, i.brand, sum(i.price - i.discount)::int as revenue, count(distinct o.id)::int as orders
       from shop.orders o join shop.order_items i on i.order_id = o.id where o.status = $1
       group by grouping sets ((1), (1, 2)) order by 1`, [status]),
    productSales(status, range, site),
    newAccounts(range),
    newAccounts(range.before),
    query<{ shipping: number; with_bump: number; unpaid: number }>(
      `select coalesce(sum(o.shipping) filter (where o.status = $4), 0)::int as shipping,
         (count(*) filter (where o.status = $4 and exists (select 1 from shop.order_items i where i.order_id = o.id and i.is_bump)))::int as with_bump,
         (count(*) filter (where o.status = 'pending'))::int as unpaid
       from shop.orders o where ${within("o.created_at")} and ${ofSite}`, [range.from, range.to, site, status]),
  ]);

  // "All time" starts with the first sale
  const shown = range.key === "all" ? { ...range, from: rows[0]?.day ?? addMonths(today, 0) } : range;
  return {
    ...totals(rows, shown, site),
    accounts: accounts ?? 0,
    previous: range.before && { ...totals(rows, range.before, site), accounts: accountsBefore ?? 0 },
    buckets: toBuckets(rows, shown, site),
    months: toBuckets(rows, { from: addMonths(today, -11), to: addDays(today, 1), by: "month" }, site),
    products,
    shipping: extra.shipping,
    withBump: extra.with_bump,
    unpaid: extra.unpaid,
  };
}

export type Report = Awaited<ReturnType<typeof salesReport>>;

/** The latest months, newest first, for choosing one. */
export const recentMonths = (count: number, today = indianDay()) =>
  Array.from({ length: count }, (_, i) => addMonths(today, -i)).map((day) => ({ key: day.slice(0, 7), title: monthName(day) }));
