import { brands, type BrandId } from "../../config/brands.ts";
import { resolveItems } from "../../shared/pricing.ts";
import { hashToken, newToken } from "../auth/passwords.ts";
import { query } from "../db/client.ts";
import { UserError } from "../errors.ts";
import { shopCatalog } from "./catalog.ts";
import { customerByToken, type Customer } from "./customers.ts";

/**
 * The checkout can't be opened by typing its address.
 *
 * 1. The visitor presses "Checkout" in a landing page's cart.
 * 2. That site's server sends us the cart and gets a ticket. It works once, for one minute.
 * 3. /checkout/enter swaps the ticket for a private cookie in that browser.
 * 4. /checkout reads the cart saved here. Nothing in the address decides what is sold.
 *
 * proxy.ts turns away typed and bookmarked visits before any of this runs.
 */
export type Checkout = { id: number; brand: BrandId; items: string[]; bumps: string[]; coupon: string; customer: Customer | null };

export const CHECKOUT_HOURS = 6;

export async function startCheckout(brand: string, ids: string[], customerToken: string, bumps: string[] = []) {
  if (!Object.hasOwn(brands, brand)) throw new UserError("Unknown website.");
  const { products } = await shopCatalog();
  const items = resolveItems(ids.slice(0, 100), products).map((p) => p.id);
  if (!items.length) throw new UserError("Your cart is empty.");
  const customer = await customerByToken(customerToken);
  const ticket = newToken();
  // Finished and abandoned checkouts are only needed for their thank-you page
  await query("delete from shop.checkouts where created_at < now() - interval '2 days'");
  await query("insert into shop.checkouts (brand, items, ticket_hash, customer_session, bumps) values ($1, $2, $3, $4, $5)", [
    brand, items.join(","), hashToken(ticket), customer && hashToken(customerToken), bumps.slice(0, 20).join(","),
  ]);
  return ticket;
}

/** Returns the token for the browser's cookie, or null for a used, old or made-up ticket. */
export async function enterCheckout(ticket: string) {
  const token = newToken();
  const [entered] = await query(
    "update shop.checkouts set ticket_hash = null, token_hash = $2 where ticket_hash = $1 and created_at > now() - interval '1 minute' returning id",
    [hashToken(ticket), hashToken(token)],
  );
  return entered ? token : null;
}

export async function checkoutByToken(token: string): Promise<Checkout | null> {
  if (!token) return null;
  const [row] = await query<{ id: number; brand: BrandId; items: string; bumps: string; coupon: string; customer_id: number | null; name: string; email: string; phone: string }>(
    `select k.id, k.brand, k.items, k.bumps, k.coupon, c.id as customer_id, c.name, c.email, c.phone
     from shop.checkouts k
     left join shop.customer_sessions s on s.token_hash = k.customer_session and s.expires_at > now()
     left join shop.customers c on c.id = s.customer_id
     where k.token_hash = $1 and k.created_at > now() - $2 * interval '1 hour'`,
    [hashToken(token), CHECKOUT_HOURS],
  );
  if (!row) return null;
  const { id, brand, items, bumps, coupon, customer_id, name, email, phone } = row;
  return { id, brand, items: items.split(",").filter(Boolean), bumps: bumps.split(",").filter(Boolean), coupon, customer: customer_id ? { id: customer_id, name, email, phone } : null };
}

/** Items can be taken out at the checkout, never added. Ticked offers are checked against the items when the order is priced. */
export const keepItems = (checkout: Checkout, ids: string[], bumps = checkout.bumps) =>
  query("update shop.checkouts set items = $1, bumps = $2 where id = $3", [checkout.items.filter((id) => ids.includes(id)).join(","), bumps.slice(0, 20).join(","), checkout.id]);
