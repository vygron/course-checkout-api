import { timingSafeEqual } from "node:crypto";
import { checkLogin, cleanEmail, cleanName, cleanPassword } from "../auth/credentials.ts";
import { hashPassword, hashToken, newToken, passwordMatches } from "../auth/passwords.ts";
import { query } from "../db/client.ts";
import { UserError } from "../errors.ts";

/** The people who run the shop. Their logins have nothing to do with customer accounts. */
export type Admin = { id: number; name: string; email: string };
type NewAdmin = { name: string; email: string; password: string };

export const ADMIN_DAYS = 7;

export async function adminByToken(token: string): Promise<Admin | null> {
  if (!token) return null;
  const [admin] = await query<Admin>(
    "select a.id, a.name, a.email from shop.sessions s join shop.admins a on a.id = s.admin_id where s.token_hash = $1 and s.expires_at > now()", [hashToken(token)]);
  return admin ?? null;
}

export const listAdmins = () => query<Admin>("select id, name, email from shop.admins order by id");
export const adminExists = async () => (await query("select 1 from shop.admins limit 1")).length > 0;

async function startSession(adminId: number) {
  const token = newToken();
  await query("delete from shop.sessions where expires_at < now()");
  await query("insert into shop.sessions values ($1, $2, now() + $3 * interval '1 day')", [hashToken(token), adminId, ADMIN_DAYS]);
  return token;
}

export const adminLogOut = (token: string) => query("delete from shop.sessions where token_hash = $1", [hashToken(token)]);

export async function adminLogIn(email: string, password: string) {
  const admin = await checkLogin("admin", email, password, async (address) =>
    (await query<{ id: number; password: string }>("select id, password from shop.admins where email = $1", [address]))[0]);
  return startSession(admin.id);
}

const checked = async ({ name, email, password }: NewAdmin) => [cleanName(name), cleanEmail(email), await hashPassword(cleanPassword(password))];

/** Makes the first login. Works only while there is none, and with the ADMIN_SETUP_CODE. */
export async function setUpAdmin(code: string, input: NewAdmin) {
  const right = process.env.ADMIN_SETUP_CODE;
  if (!right) throw new UserError("ADMIN_SETUP_CODE is not set for this site.");
  if (!timingSafeEqual(Buffer.from(hashToken(code)), Buffer.from(hashToken(right)))) throw new UserError("That setup code is not right.");
  const [admin] = await query<{ id: number }>("insert into shop.admins (name, email, password) select $1, $2, $3 where not exists (select 1 from shop.admins) returning id", await checked(input));
  if (!admin) throw new UserError("There is already a login. Please log in.", 409);
  return startSession(admin.id);
}

export async function addAdmin(input: NewAdmin) {
  const values = await checked(input);
  const added = await query("insert into shop.admins (name, email, password) values ($1, $2, $3) on conflict do nothing returning id", values);
  if (!added.length) throw new UserError("That email already has a login.");
  return values[0];
}

/** Nobody can remove their own login, so there is always one left. */
export async function removeAdmin(me: Admin, id: number) {
  if (id !== me.id) await query("delete from shop.admins where id = $1", [id]);
}

/** Logs the admin out everywhere and returns a new login for this browser. */
export async function changeAdminPassword(me: Admin, current: string, next: string) {
  const [{ password }] = await query<{ password: string }>("select password from shop.admins where id = $1", [me.id]);
  if (!(await passwordMatches(current, password))) throw new UserError("Your current password is not right.");
  await query("update shop.admins set password = $1 where id = $2", [await hashPassword(cleanPassword(next)), me.id]);
  await query("delete from shop.sessions where admin_id = $1", [me.id]);
  return startSession(me.id);
}
