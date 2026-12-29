import { createHash } from "node:crypto";
import { callbackOf, clients } from "../../config/clients.ts";
import { hashToken, newToken } from "../auth/passwords.ts";
import { query } from "../db/client.ts";
import { UserError } from "../errors.ts";
import { startSession } from "./customers.ts";

/**
 * One login for every website. Each website has its own domain, so they can't share a cookie.
 *
 * 1. A website sends the visitor to /sso/authorize with a random `state` and a `code_challenge`.
 * 2. The visitor logs in here once. This address keeps the central login in a private cookie.
 * 3. They go back to the website with a code. It works once, for one minute, for that website only.
 * 4. The website's server swaps the code, with its secret `code_verifier` and SHOP_API_KEY, for a login token.
 *
 * On the next website, step 2 is skipped. Logging out on one website ends the central login and every login made from it.
 */
export const SSO_DAYS = 30;

export type AuthRequest = { client: string; redirectUri: string; state: string; challenge: string };

const isChallenge = (s: string) => /^[A-Za-z0-9_-]{43}$/.test(s);

/** Checks where the visitor came from. Nobody is ever sent to an address that isn't on our list. */
export function readAuthRequest(params: Record<string, unknown>): AuthRequest {
  const get = (name: string) => (typeof params[name] === "string" ? params[name] : "");
  const all = clients(), client = get("client");
  if (!Object.hasOwn(all, client)) throw new UserError("Unknown website.");
  const redirectUri = get("redirect_uri"), state = get("state"), challenge = get("code_challenge");
  if (redirectUri !== callbackOf(all[client])) throw new UserError("That return address is not allowed.");
  if (!state || state.length > 500) throw new UserError("The login link is incomplete. Please start again from the website.");
  if (!isChallenge(challenge) || get("code_challenge_method") !== "S256") throw new UserError("The login link is incomplete. Please start again from the website.");
  return { client, redirectUri, state, challenge };
}

export const authQuery = ({ client, redirectUri, state, challenge }: AuthRequest) =>
  new URLSearchParams({ client, redirect_uri: redirectUri, state, code_challenge: challenge, code_challenge_method: "S256" }).toString();

export function returnTo(request: AuthRequest, answer: Record<string, string>) {
  const url = new URL(request.redirectUri);
  url.search = new URLSearchParams({ ...answer, state: request.state }).toString();
  return url.toString();
}

/** Starts the central login and ends the one this browser had before. Returns the token for the cookie. */
export async function startSso(customerId: number, previous = "") {
  if (previous) await endSso(previous);
  const token = newToken();
  await query("delete from shop.sso_sessions where expires_at < now()");
  await query("insert into shop.sso_sessions (token_hash, customer_id, expires_at) values ($1, $2, now() + $3 * interval '1 day')", [hashToken(token), customerId, SSO_DAYS]);
  return token;
}

/** Also logs out the websites this central login was used for. */
export const endSso = (token: string) => query("delete from shop.sso_sessions where token_hash = $1", [hashToken(token)]);

/** A code for the website, or null when the visitor has to log in first. */
export async function issueCode(request: AuthRequest, ssoToken: string) {
  if (!ssoToken) return null;
  const code = newToken();
  await query("delete from shop.sso_codes where expires_at < now()");
  const [made] = await query(
    `insert into shop.sso_codes (code_hash, client, redirect_uri, challenge, sso_hash, expires_at)
     select $1, $2, $3, $4, token_hash, now() + interval '1 minute' from shop.sso_sessions where token_hash = $5 and expires_at > now() returning client`,
    [hashToken(code), request.client, request.redirectUri, request.challenge, hashToken(ssoToken)],
  );
  return made ? code : null;
}

/** Called by the website's server. Any try uses the code up, so a stolen one can't be tested twice. */
export async function redeemCode(input: { client: string; code: string; verifier: string; redirectUri: string }) {
  const [found] = await query<{ client: string; redirect_uri: string; challenge: string; sso_hash: string; customer_id: number }>(
    `delete from shop.sso_codes c using shop.sso_sessions s
     where c.code_hash = $1 and s.token_hash = c.sso_hash and c.expires_at > now() and s.expires_at > now()
     returning c.client, c.redirect_uri, c.challenge, c.sso_hash, s.customer_id`,
    [hashToken(input.code)],
  );
  const proof = createHash("sha256").update(input.verifier).digest("base64url");
  if (!found || found.client !== input.client || found.redirect_uri !== input.redirectUri || found.challenge !== proof)
    throw new UserError("That login has expired. Please try again.", 401);
  return startSession(found.customer_id, found.sso_hash);
}
