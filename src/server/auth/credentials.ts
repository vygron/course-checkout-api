import { UserError } from "../errors.ts";
import { hashPassword, newToken, passwordMatches } from "./passwords.ts";
import { checkNotLocked, recordFailure } from "./throttle.ts";

export function cleanEmail(value: string) {
  const email = value.trim().toLowerCase();
  if (email.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new UserError("Please add a valid email address.");
  return email;
}

export function cleanName(value: string) {
  const name = value.trim();
  if (!name || name.length > 80) throw new UserError("Please add your name.");
  return name;
}

export function cleanPassword(value: string) {
  if (value.length < 10 || value.length > 200) throw new UserError("The password needs at least 10 characters.");
  return value;
}

/** Checks a login with guess protection. `kind` keeps admin and customer lockouts apart. */
export async function checkLogin<T extends { password: string | null }>(kind: "admin" | "customer", email: string, password: string, find: (email: string) => Promise<T | undefined>) {
  const address = email.trim().toLowerCase().slice(0, 150);
  const login = `${kind}:${address}`;
  await checkNotLocked(login);
  const account = await find(address);
  // Compare even when the email is unknown, so timing doesn't reveal who has an account
  const right = await passwordMatches(password.slice(0, 200), account?.password ?? (await hashPassword(newToken())));
  if (!account || !right) {
    await recordFailure(login);
    throw new UserError("That email and password don’t match.", 401);
  }
  return account;
}
