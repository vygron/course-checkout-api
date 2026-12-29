import { checkLogin, cleanEmail, cleanName, cleanPassword } from "../auth/credentials.ts";
import { checkNotLocked, recordFailure } from "../auth/throttle.ts";
import { hashPassword, hashToken, newToken, passwordMatches } from "../auth/passwords.ts";
import { brands, type BrandId } from "../../config/brands.ts";
import { query } from "../db/client.ts";
import { UserError } from "../errors.ts";
import { emailReady } from "./emails.ts";
import { accessLinks, type OrderStatus } from "./orders.ts";

/**
 * Customer accounts, shared by both landing pages.
 *
 * Emails of password sign-ups are not verified yet, so an order only joins an account when it was placed
 * while logged in. Never attach orders by matching the email address: anyone could
 * sign up with someone else's and collect their courses.
 */
export type Customer = { id: number; name: string; email: string; phone: string };

const SITE_DAYS = 30;

/** A login for one website. `ssoHash` ties it to the central login it came from, so both end together. */
export async function startSession(customerId: number, ssoHash: string | null = null) {
  const token = newToken();
  await query("delete from shop.customer_sessions where expires_at < now()");
  await query("insert into shop.customer_sessions (token_hash, customer_id, expires_at, sso_hash) values ($1, $2, now() + $3 * interval '1 day', $4)", [hashToken(token), customerId, SITE_DAYS, ssoHash]);
  return token;
}

/** Makes an account and returns its ID. */
export async function register(input: { name: string; email: string; password: string }) {
  const name = cleanName(input.name), email = cleanEmail(input.email), password = await hashPassword(cleanPassword(input.password));
  const [customer] = await query<{ id: number }>("insert into shop.customers (name, email, password) values ($1, $2, $3) on conflict do nothing returning id", [name, email, password]);
  if (!customer) throw new UserError("That email already has an account. Please log in.", 409);
  return customer.id;
}

/** The ID of the account with this email and password. */
export async function checkPassword(email: string, password: string) {
  const customer = await checkLogin("customer", email, password, async (address) =>
    (await query<{ id: number; password: string | null }>("select id, password from shop.customers where email = $1", [address]))[0]);
  return customer.id;
}

export async function customerByToken(token: string): Promise<Customer | null> {
  if (!token) return null;
  const [customer] = await query<Customer>(
    "select c.id, c.name, c.email, c.phone from shop.customer_sessions s join shop.customers c on c.id = s.customer_id where s.token_hash = $1 and s.expires_at > now()",
    [hashToken(token)],
  );
  return customer ?? null;
}

export async function requireCustomer(token: string) {
  const customer = await customerByToken(token);
  if (!customer) throw new UserError("Please log in again.", 401);
  return customer;
}

/** Logs out of every website in this browser, and closes any checkout opened from this login. Other devices stay logged in. */
export async function logOut(token: string) {
  await query("delete from shop.sso_sessions where token_hash = (select sso_hash from shop.customer_sessions where token_hash = $1)", [hashToken(token)]);
  await query("delete from shop.customer_sessions where token_hash = $1", [hashToken(token)]);
}

/** Ends every login on every device, the central ones included. */
async function endAllLogins(customerId: number) {
  await query("delete from shop.sso_sessions where customer_id = $1", [customerId]);
  await query("delete from shop.customer_sessions where customer_id = $1", [customerId]);
}

export async function hasPassword(customerId: number) {
  const [row] = await query<{ has: boolean }>("select password is not null as has from shop.customers where id = $1", [customerId]);
  return !!row?.has;
}

export async function updateProfile(token: string, input: { name: string; phone: string }) {
  const { id } = await requireCustomer(token);
  const phone = input.phone.trim();
  const digits = phone.replace(/\D/g, "").length;
  if (phone && (digits < 7 || digits > 15 || phone.length > 25)) throw new UserError("Please add your phone number with country code.");
  await query("update shop.customers set name = $1, phone = $2 where id = $3", [cleanName(input.name), phone, id]);
}

/** An account without a password can add one here. */
export async function changePassword(token: string, current: string, next: string) {
  const { id } = await requireCustomer(token);
  const [{ password }] = await query<{ password: string | null }>("select password from shop.customers where id = $1", [id]);
  if (password && !(await passwordMatches(current, password))) throw new UserError("Your current password is not right.");
  await setPassword(id, next);
  return startSession(id);
}

/** Logs the customer out everywhere. */
async function setPassword(customerId: number, password: string) {
  await query("update shop.customers set password = $1 where id = $2", [await hashPassword(cleanPassword(password)), customerId]);
  await endAllLogins(customerId);
  await query("delete from shop.password_resets where customer_id = $1", [customerId]);
}

/** "Forgot your password?" Returns what the email needs, or null when nobody has that address. */
export async function requestReset(brand: string, address: string) {
  if (!Object.hasOwn(brands, brand)) throw new UserError("Unknown website.");
  const email = cleanEmail(address), site = brand as BrandId;
  if (!emailReady(site)) throw new UserError("Password emails aren’t available yet. Please message us and we’ll help you.", 503);
  await checkNotLocked(`reset:${email}`, 3); // so nobody can fill someone's inbox
  await recordFailure(`reset:${email}`);
  const [customer] = await query<{ id: number; name: string }>("select id, name from shop.customers where email = $1", [email]);
  if (!customer) return null;
  const token = newToken();
  await query("delete from shop.password_resets where expires_at < now()");
  await query("insert into shop.password_resets (token_hash, customer_id, expires_at) values ($1, $2, now() + interval '1 hour')", [hashToken(token), customer.id]);
  return { brand: site, name: customer.name, email, token };
}

/** The link in the email works once. Logs out everywhere, and returns the account's ID. */
export async function finishReset(token: string, password: string) {
  cleanPassword(password); // first, so a password that is too short doesn't use up the link
  const [used] = await query<{ customer_id: number }>("delete from shop.password_resets where token_hash = $1 and expires_at > now() returning customer_id", [hashToken(token)]);
  if (!used) throw new UserError("This link has expired or was already used. Please ask for a new one.");
  await setPassword(used.customer_id, password);
  return used.customer_id;
}

/** For the admin, when a customer can't use the email. */
export async function resetPassword(customerId: number) {
  const [customer] = await query<Customer>("select id, name, email, phone from shop.customers where id = $1", [customerId]);
  if (!customer) throw new UserError("That customer no longer exists.");
  const password = newToken().slice(0, 14);
  await setPassword(customer.id, password);
  return { customer, password };
}

/* ---------- purchases ---------- */

type OrderRow = {
  id: string; number: number; created_at: Date; status: OrderStatus; total: number; shipping: number; coupon: string; discount: number; name: string; phone: string; address: string;
  payment: string | null; posted_at: Date | null; tracking: string; items: { name: string; price: number; format: string; image: string }[];
};

/** Finished orders with everything the customer may see, newest first. */
export async function customerOrders(customerId: number) {
  const orders = await query<OrderRow>(
    `select o.id, o.number, o.created_at, o.status, o.total, o.shipping, o.coupon, o.discount, o.name, o.phone, o.address, o.razorpay_payment_id as payment, o.posted_at, o.tracking,
       (select json_agg(json_build_object('name', i.name, 'price', i.price, 'format', coalesce(p.format, ''), 'image', coalesce(p.image, '')))
         from shop.order_items i left join shop.products p on p.id = i.product_id where i.order_id = o.id) as items
     from shop.orders o where o.customer_id = $1 and o.status <> 'pending' order by o.created_at desc`,
    [customerId],
  );
  return Promise.all(orders.map(async ({ id, created_at, posted_at, status, ...order }) => ({
    ...order, demo: status === "demo", date: new Date(created_at).toISOString(), posted: posted_at && new Date(posted_at).toISOString(), links: await accessLinks(id),
  })));
}

export const listCustomers = () =>
  query<Customer & { created_at: Date; orders: number; spent: number }>(
    `select c.id, c.name, c.email, c.phone, c.created_at, count(o.id)::int as orders, coalesce(sum(o.total), 0)::int as spent
     from shop.customers c left join shop.orders o on o.customer_id = c.id and o.status = 'paid'
     group by c.id order by c.created_at desc limit 500`);
