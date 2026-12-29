import { query } from "../db/client.ts";
import { UserError } from "../errors.ts";

const MAX_FAILURES = 8;

/** Stops password guessing: 8 wrong tries lock that login for 15 minutes. */
export async function checkNotLocked(login: string, most = MAX_FAILURES) {
  await query("delete from shop.login_failures where at < now() - interval '15 minutes'");
  const [{ n }] = await query<{ n: number }>("select count(*)::int as n from shop.login_failures where email = $1", [login]);
  if (n >= most) throw new UserError("Too many tries. Please wait 15 minutes.", 429);
}

export const recordFailure = (login: string) => query("insert into shop.login_failures (email) values ($1)", [login]);
