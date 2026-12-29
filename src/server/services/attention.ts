import { policyKinds } from "../../shared/policies.ts";
import { query } from "../db/client.ts";
import { needsLink } from "../../shared/pricing.ts";
import { allProducts } from "./catalog.ts";
import { emailsReady } from "./emails.ts";
import { razorpayKeys } from "./razorpay.ts";

export type Task = { text: string; href?: string };

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Things the shop owner should deal with. Shown by the bell and on the dashboard. */
export async function attention(): Promise<Task[]> {
  const [products, [orders]] = await Promise.all([
    allProducts(),
    query<{ post: number; unpaid: number; unsent: number; policies: number }>(
      `select (count(*) filter (where status = 'paid' and address <> '' and posted_at is null))::int as post,
         (count(*) filter (where status = 'pending' and created_at > now() - interval '7 days'))::int as unpaid,
         (count(*) filter (where status = 'paid' and emailed_at is null and paid_at between now() - interval '30 days' and now() - interval '5 minutes'))::int as unsent,
         (select count(*) from shop.policies where live)::int as policies
       from shop.orders`),
  ]);
  const noLink = products.filter((p) => p.active && needsLink(p)).length;
  return [
    ...(orders.post ? [{ text: `${count(orders.post, "printed order is", "printed orders are")} waiting to be posted.`, href: "/admin/orders?status=post" }] : []),
    ...(noLink ? [{ text: `${count(noLink, "product has", "products have")} no course or file link, so buyers get nothing to open after paying.`, href: "/admin/products?show=nolink" }] : []),
    ...(orders.unpaid ? [{ text: `${count(orders.unpaid, "payment was", "payments were")} started in the last 7 days but not finished. You could message those buyers.`, href: "/admin/orders?status=pending" }] : []),
    ...(emailsReady() && orders.unsent ? [{ text: `${count(orders.unsent, "paid order has", "paid orders have")} had no email with the order details. Open the order to send it.`, href: "/admin/orders?status=paid" }] : []),
    ...(orders.policies < 2 * policyKinds.length ? [{ text: `${2 * policyKinds.length - orders.policies} policy pages (privacy, refunds, shipping…) are not on the websites yet. Razorpay asks for them.`, href: "/admin/policies" }] : []),
    ...(emailsReady() ? [] : [{ text: "Emails aren’t switched on, so buyers get no order email and can’t reset a forgotten password themselves." }]),
    ...(razorpayKeys() ? [] : [{ text: "Razorpay isn’t connected, so the checkout takes no real payments yet." }]),
  ];
}
