import { resolveItems } from "../../shared/pricing.ts";
import { query } from "../db/client.ts";
import { UserError } from "../errors.ts";
import { shopCatalog } from "./catalog.ts";

/** A customer's cart. It belongs to the account, so every website shows the same one. */

const savedIds = async (customerId: number) =>
  (await query<{ product_id: string }>("select product_id from shop.cart_items where customer_id = $1 order by added_at, product_id", [customerId])).map((r) => r.product_id);

/** Products taken off sale stay saved but aren't shown. `origin` is the website that holds the pictures. */
export async function cartOf(customerId: number, origin: string) {
  const [ids, { products }] = await Promise.all([savedIds(customerId), shopCatalog()]);
  const items = resolveItems(ids, products).map((p) => ({ ...p, image: p.image && origin + p.image }));
  return { items, total: items.reduce((sum, p) => sum + p.price, 0) };
}

/** Adding twice changes nothing. A bundle takes the place of the products inside it. */
export async function addToCart(customerId: number, productId: string) {
  const id = productId.trim().toUpperCase();
  const [saved, { products }] = await Promise.all([savedIds(customerId), shopCatalog()]);
  if (!products.some((p) => p.id === id)) throw new UserError("That product isn’t available any more.", 404);
  await query("insert into shop.cart_items (customer_id, product_id) values ($1, $2) on conflict do nothing", [customerId, id]);
  const all = [...saved, id], kept = resolveItems(all, products).map((p) => p.id);
  const inside = all.filter((x) => products.some((p) => p.id === x) && !kept.includes(x));
  if (inside.length) await query("delete from shop.cart_items where customer_id = $1 and product_id = any(string_to_array($2, ','))", [customerId, inside.join(",")]);
}

export const removeFromCart = (customerId: number, productId: string) =>
  query("delete from shop.cart_items where customer_id = $1 and product_id = $2", [customerId, productId]);

/** Takes a finished order's products out of the cart. Safe to repeat: anything added after the order was placed stays. */
export const removeBought = (orderId: string) =>
  query(
    `delete from shop.cart_items c using shop.orders o, shop.order_items i
     where o.id = $1 and i.order_id = o.id and c.customer_id = o.customer_id and c.product_id = i.product_id and c.added_at <= o.created_at`,
    [orderId],
  );
