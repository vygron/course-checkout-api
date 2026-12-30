import type { Buyer } from "../../shared/buyer.ts";
import { query } from "../db/client.ts";
import type { OrderLine } from "../../shared/pricing.ts";
import { removeBought } from "./cart.ts";
import { allProducts } from "./catalog.ts";

export type OrderStatus = "pending" | "paid" | "demo";

export async function saveOrder(o: {
  status: "pending" | "demo"; total: number; shipping: number; lines: OrderLine[]; buyer: Buyer; needsShipping: boolean; razorpayOrderId: string | null; customerId?: number; checkoutId?: number; brand?: string; coupon?: string; discount?: number;
}) {
  const { name, email, phone, address, city, state, pin } = o.buyer;
  const [saved] = await query<{ order_id: string }>(
    `with o as (
       insert into shop.orders (status, total, shipping, name, email, phone, address, razorpay_order_id, customer_id, checkout_id, brand, coupon, discount)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $10, $11, $12, $13, $14) returning id
     )
     insert into shop.order_items (order_id, product_id, name, brand, price, is_bump, discount)
     select o.id, x.id, x.name, x.brand, x.price, x."isBump", coalesce(x.discount, 0)
     from o, json_to_recordset($9::text::json) as x(id text, name text, brand text, price int, "isBump" boolean, discount int)
     returning order_id`,
    [o.status, o.total, o.shipping, name, email, phone, o.needsShipping ? `${address}, ${city}, ${state} ${pin}, India` : "", o.razorpayOrderId, JSON.stringify(o.lines), o.customerId ?? null, o.checkoutId ?? null, o.brand ?? "", o.coupon ?? "", o.discount ?? 0],
  );
  if (saved && o.status === "demo") await removeBought(saved.order_id);
}

/** Safe to call twice: the browser and Razorpay's webhook may both report the same payment. */
export async function markPaid(razorpayOrderId: string, paymentId: string) {
  const [order] = await query<{ id: string }>(
    `update shop.orders set status = 'paid', paid_at = coalesce(paid_at, now()), razorpay_payment_id = $2
     where razorpay_order_id = $1 returning id`,
    [razorpayOrderId, paymentId],
  );
  if (order) await removeBought(order.id);
  return order?.id;
}

/** Course and download links for a paid order. A bundle without its own link gives the links of what's inside. */
export async function accessLinks(orderId: string) {
  const bought = await query<{ product_id: string }>(
    "select i.product_id from shop.order_items i join shop.orders o on o.id = i.order_id where o.id = $1 and o.status = 'paid'", [orderId]);
  const products = await allProducts();
  const find = (id: string) => products.find((p) => p.id === id);
  return bought
    .flatMap(({ product_id }) => {
      const p = find(product_id);
      return !p ? [] : p.accessUrl || !p.includes?.length ? [p] : p.includes.map(find).filter((x) => !!x);
    })
    .filter((p) => p.accessUrl)
    .map((p) => ({ name: p.name, url: p.accessUrl }));
}

/** The finished order of one checkout, for its thank-you page. */
export async function finishedOrder(checkoutId: number) {
  const [order] = await query<{ id: string; number: number; status: OrderStatus; total: number; shipping: number; coupon: string; discount: number; name: string; email: string; address: string; payment: string | null; lines: OrderLine[] }>(
    `select o.id, o.number, o.status, o.total, o.shipping, o.coupon, o.discount, o.name, o.email, o.address, o.razorpay_payment_id as payment,
       (select json_agg(json_build_object('id', i.product_id, 'name', i.name, 'brand', i.brand, 'price', i.price, 'isBump', i.is_bump)) from shop.order_items i where i.order_id = o.id) as lines
     from shop.orders o where o.checkout_id = $1 and o.status in ('paid', 'demo') order by o.created_at limit 1`,
    [checkoutId],
  );
  return order ? { ...order, links: await accessLinks(order.id) } : null;
}

/* ---------- for the admin ---------- */

export type Order = {
  id: string; number: number; created_at: Date; status: OrderStatus; total: number; shipping: number; coupon: string; discount: number; name: string; email: string; phone: string; address: string;
  razorpay_payment_id: string | null; posted_at: Date | null; tracking: string; emailed_at: Date | null;
  items: { name: string; brand: string; price: number; is_bump: boolean; format: string }[];
};

/** "post" means paid printed books that still have to be sent. */
export type OrderFilter = { status?: OrderStatus | "post" | ""; site?: string; month?: string; search?: string };

const PAGE = 20;

export async function listOrders({ status = "", site = "", month = "", search = "" }: OrderFilter = {}, page = 1, size = PAGE) {
  const where = `($1 = '' or case when $1 = 'post' then o.status = 'paid' and o.address <> '' and o.posted_at is null else o.status = $1 end)
    and ($2 = '' or exists (select 1 from shop.order_items i where i.order_id = o.id and i.brand = $2))
    and ($3 = '' or to_char(o.created_at at time zone 'Asia/Kolkata', 'YYYY-MM') = $3)
    and ($4 = '' or position(lower($4) in lower(concat_ws(' ', o.number, o.name, o.email, o.phone, o.razorpay_payment_id, o.coupon))) > 0)`;
  const values = [status, site, month, search.trim()];
  const [orders, [{ count }]] = await Promise.all([
    query<Order>(
      `select o.id, o.number, o.created_at, o.status, o.total, o.shipping, o.coupon, o.discount, o.name, o.email, o.phone, o.address, o.razorpay_payment_id, o.posted_at, o.tracking, o.emailed_at,
         (select json_agg(json_build_object('name', i.name, 'brand', i.brand, 'price', i.price, 'is_bump', i.is_bump, 'format', coalesce(p.format, '')))
           from shop.order_items i left join shop.products p on p.id = i.product_id where i.order_id = o.id) as items
       from shop.orders o where ${where} order by o.created_at desc limit $5 offset $6`,
      [...values, size, (page - 1) * size],
    ),
    query<{ count: number }>(`select count(*)::int as count from shop.orders o where ${where}`, values),
  ]);
  return { orders, count, pages: Math.max(1, Math.ceil(count / size)) };
}

/** The buyer sees this, with the tracking number, in their account. True the first time, when the buyer should be told. */
export async function markPosted(orderId: string, tracking: string) {
  const [first] = await query("update shop.orders set posted_at = now(), tracking = $2 where id::text = $1 and address <> '' and status <> 'pending' and posted_at is null returning id", [orderId, tracking]);
  return !!first;
}
