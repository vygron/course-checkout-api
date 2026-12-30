import assert from "node:assert/strict";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { after, test } from "node:test";

Object.assign(process.env, {
  NODE_ENV: "test", LOCAL_DB_DIR: "memory://", SHOP_API_KEY: "test-key", API_URL: "https://login.example", CHECKOUT_URL: "https://shop.example",
  RAINBOW_URL: "https://rainbow.example", SIDDHI_URL: "https://siddhi.example", COURSES_URL: "https://courses.example", RAZORPAY_WEBHOOK_SECRET: "hook-secret",
});
for (const name of ["DATABASE_URL", "RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RESEND_API_KEY"]) delete process.env[name];

// Loaded after the settings above, because addresses are read when brands.ts loads
const { createApp } = await import("../src/create-app.ts");
const { query } = await import("../src/server/db/client.ts");
const { saveOrder } = await import("../src/server/services/orders.ts");
const { emptyBuyer } = await import("../src/shared/buyer.ts");

const app = await createApp();
await app.init();
await app.getHttpAdapter().getInstance().ready();
after(() => app.close());

type Send = { method?: "GET" | "POST"; body?: unknown; form?: Record<string, string>; headers?: Record<string, string> };
async function send(url: string, { method, body, form, headers = {} }: Send = {}) {
  const res = await app.inject({
    url, method: method ?? (body !== undefined || form ? "POST" : "GET"),
    headers: { ...(body !== undefined && { "content-type": "application/json" }), ...(form && { "content-type": "application/x-www-form-urlencoded", origin: "https://login.example" }), ...headers },
    payload: form ? new URLSearchParams(form).toString() : body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  const cookies = [res.headers["set-cookie"] ?? []].flat();
  return { status: res.statusCode, text: res.body, json: () => JSON.parse(res.body), headers: res.headers, cookies, cookie: cookies.map((c) => c.split(";")[0]).join("; "), to: String(res.headers.location ?? "") };
}
const shop = (url: string, body: unknown, token = "") => send(url, { body, headers: { "x-shop-key": "test-key", ...(token && { authorization: `Bearer ${token}` }) } });
const me = (token: string) => send("/api/customer/me", { headers: { "x-shop-key": "test-key", authorization: `Bearer ${token}` } });

/** What a website does to log someone in. */
function visit(client: string) {
  const verifier = randomBytes(32).toString("base64url"), redirect_uri = `https://${client}.example/auth/callback`;
  const params = new URLSearchParams({ client, redirect_uri, state: `state-${client}`, code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256" });
  const swap = (code: string, other = {}) => shop("/api/sso/token", { client, code, code_verifier: verifier, redirect_uri, ...other });
  return { query: params.toString(), params, swap };
}
const codeIn = (url: string) => new URL(url).searchParams.get("code") ?? "";

/** Makes an account through the pages. Returns the central cookie and the way back. */
async function join(client: string, email: string) {
  const v = visit(client);
  const made = await send(`/sso/signup?${v.query}`, { form: { name: "Asha", email, password: "ten letters long" } });
  assert.equal(made.status, 303, made.text);
  const back = await send(made.to, { headers: { cookie: made.cookie } });
  return { ...v, cookie: made.cookie, raw: made.cookies[0], back: back.to };
}

test("log in on one website, and the others need no password", async () => {
  const first = visit("rainbow");
  assert.equal((await send(`/sso/authorize?${first.query}`)).to, `/sso/login?${first.query}`);
  const { cookie, raw, back, swap } = await join("rainbow", "asha@example.com");
  assert.match(raw, /^__Host-shop_sso=[^;]+; Path=\/; Max-Age=\d+; HttpOnly; SameSite=Lax; Secure$/);
  assert.match(back, /^https:\/\/rainbow\.example\/auth\/callback\?code=.+&state=state-rainbow$/);
  const rainbow = (await swap(codeIn(back))).json().token;
  assert.equal((await me(rainbow)).json().email, "asha@example.com");

  const tokens = [rainbow];
  for (const client of ["siddhi", "courses"]) {
    const next = visit(client);
    const quiet = await send(`/sso/authorize?${next.query}&prompt=none`, { headers: { cookie } });
    assert.ok(quiet.to.startsWith(`https://${client}.example/auth/callback?code=`), quiet.to);
    const { token } = (await next.swap(codeIn(quiet.to))).json();
    assert.equal((await me(token)).json().email, "asha@example.com");
    tokens.push(token);
  }

  assert.equal((await shop("/api/customer/logout", {}, tokens[1])).status, 200);
  for (const token of tokens) assert.equal((await me(token)).status, 401, "logged out everywhere");
  const after = await send(`/sso/authorize?${first.query}&prompt=none`, { headers: { cookie } });
  assert.equal(after.to, "https://rainbow.example/auth/callback?error=login_required&state=state-rainbow");
});

test("a login code works once, only for its website and its browser", async () => {
  const { cookie, back, swap } = await join("rainbow", "codes@example.com");
  assert.equal((await send("/api/sso/token", { body: { client: "rainbow", code: codeIn(back) } })).status, 403, "needs the shop key");
  assert.equal((await swap(codeIn(back))).status, 200);
  assert.equal((await swap(codeIn(back))).status, 401, "second use");

  const fresh = async () => {
    const v = visit("rainbow");
    return { ...v, code: codeIn((await send(`/sso/authorize?${v.query}`, { headers: { cookie } })).to) };
  };
  const stolen = await fresh();
  assert.equal((await stolen.swap(stolen.code, { code_verifier: "guess" })).status, 401);
  assert.equal((await stolen.swap(stolen.code)).status, 401, "a failed try uses the code up");
  const other = await fresh();
  assert.equal((await other.swap(other.code, { client: "siddhi", redirect_uri: "https://siddhi.example/auth/callback" })).status, 401);
  const late = await fresh();
  await query("update shop.sso_codes set expires_at = now() - interval '1 second'");
  assert.equal((await late.swap(late.code)).status, 401, "expired");
});

test("nobody is sent to an unknown address, and other websites can't send the forms", async () => {
  for (const [name, value] of [["redirect_uri", "https://evil.example/auth/callback"], ["redirect_uri", "https://siddhi.example/auth/callback"], ["client", "toString"], ["code_challenge", "short"], ["code_challenge_method", "plain"], ["state", ""]]) {
    const { params } = visit("rainbow");
    params.set(name, value);
    const res = await send(`/sso/authorize?${params}`);
    assert.deepEqual([res.status, res.to], [400, ""], name);
  }
  const { query: q } = visit("rainbow");
  const form = { email: "asha@example.com", password: "ten letters long" };
  for (const origin of ["https://evil.example", "null"]) assert.equal((await send(`/sso/login?${q}`, { form, headers: { origin } })).status, 403);
  assert.equal((await send(`/sso/login?${q}`, { form })).status, 303);
});

test("login pages show problems safely", async () => {
  const { query: q, params } = visit("siddhi");
  const wrong = await send(`/sso/login?${q}`, { form: { email: '"><script>x</script>', password: "wrong password" } });
  assert.equal(wrong.status, 401);
  assert.match(wrong.text, /don’t match/);
  assert.ok(!wrong.text.includes("<script"));
  params.set("state", '"><script>x</script>');
  const page = await send(`/sso/login?${params}`);
  assert.ok(page.status === 200 && !page.text.includes("<script"));
  assert.match(String(page.headers["content-security-policy"]), /frame-ancestors 'none'; form-action 'self' https:\/\/rainbow\.example/);
});

test("logging in as someone else ends the first person's logins", async () => {
  const first = await join("rainbow", "first@example.com");
  const token = (await first.swap(codeIn(first.back))).json().token;
  await join("rainbow", "second@example.com");
  const { query: q } = visit("rainbow");
  assert.equal((await send(`/sso/authorize?${q}&prompt=login`, { headers: { cookie: first.cookie } })).to, `/sso/login?${q}`);
  assert.equal((await send(`/sso/login?${q}`, { form: { email: "second@example.com", password: "ten letters long" }, headers: { cookie: first.cookie } })).status, 303);
  assert.equal((await me(token)).status, 401);
});

test("a new password ends the central login too", async () => {
  const { cookie, back, swap } = await join("rainbow", "change@example.com");
  const token = (await swap(codeIn(back))).json().token;
  const changed = await shop("/api/customer/password", { current: "ten letters long", password: "another long one" }, token);
  assert.equal((await me(changed.json().token)).status, 200);
  assert.equal((await me(token)).status, 401);
  assert.match((await send(`/sso/authorize?${visit("siddhi").query}&prompt=none`, { headers: { cookie } })).to, /error=login_required/);
});

const buyer = { name: "Asha", email: "asha@example.com", email2: "asha@example.com", phone: "+91 9000000000", address: "1 Test St", city: "Chennai", state: "TN", pin: "600001" };
async function openCheckout(items: string, token = "") {
  const { ticket } = (await shop("/api/checkout/start", { brand: "siddhi", items }, token)).json();
  const entered = await send(`/checkout/enter?ticket=${encodeURIComponent(ticket)}`);
  const [{ id }] = await query<{ id: number }>("select max(id)::int as id from shop.checkouts");
  const post = (url: string, body: object) => send(url, { body: { checkout: id, ...body }, headers: { cookie: entered.cookie } });
  return { ticket, id, entered, post };
}

test("a cart from a logged-in customer becomes an order in their account", async () => {
  const { back, swap } = await join("siddhi", "buyer@example.com");
  const token = (await swap(codeIn(back))).json().token;
  assert.equal((await send("/api/checkout/start", { body: { brand: "siddhi", items: "SB-BIBLE" } })).status, 403);
  const { ticket, entered, post } = await openCheckout("SB-GITA-12,SB-BIBLE", token);
  assert.deepEqual([entered.status, entered.to], [303, "/checkout"]);
  assert.equal((await send(`/checkout/enter?ticket=${ticket}`)).cookie, "", "second use");

  const order = (more: object) => post("/api/orders", { items: ["SB-GITA-12", "SB-BIBLE"], bumps: [], buyer, shownTotal: 978, ...more });
  assert.equal((await order({ shownTotal: 1 })).status, 409);
  assert.equal((await order({ items: ["SB-TAMIL-L1"] })).status, 400, "not in the cart");
  const bad = await order({ buyer: { ...buyer, pin: "1010" } });
  assert.deepEqual([bad.status, bad.json().errors], [422, { pin: "Please add a 6-digit Indian PIN code" }]);
  assert.equal((await order({ checkout: 999 })).status, 409);
  assert.equal((await send("/api/orders", { body: {} })).status, 403);
  assert.deepEqual((await order({})).json(), { demo: true, total: 978 });
  assert.equal((await order({})).status, 409, "already complete");
  assert.deepEqual((await me(token)).json().orders.map((o: { total: number }) => o.total), [978]);
});

test("coupons and removed items are kept on the checkout", async () => {
  await query("insert into shop.coupons (code, kind, amount) values ('TEN', 'percent', 10)");
  const { id, post } = await openCheckout("SB-GITA-12,SB-SHIVA");
  assert.equal((await post("/api/checkout/coupon", { code: "nope" })).status, 400);
  assert.equal((await post("/api/checkout/coupon", { code: "ten" })).json().coupon.code, "TEN");
  await post("/api/checkout/items", { items: "SB-SHIVA,SB-BIBLE", bumps: "" });
  assert.deepEqual(await query("select items from shop.checkouts where id = $1", [id]), [{ items: "SB-SHIVA" }]);
  assert.deepEqual((await post("/api/orders", { items: ["SB-SHIVA"], bumps: [], coupon: "TEN", buyer, shownTotal: 300 })).json(), { demo: true, total: 300 });
});

test("only a signed webhook marks an order as paid", async () => {
  await saveOrder({ status: "pending", total: 499, shipping: 0, lines: [{ id: "SB-GITA-12", name: "Gita", brand: "siddhi", price: 499, isBump: false }], buyer: { ...emptyBuyer, ...buyer }, needsShipping: false, razorpayOrderId: "order_1" });
  const status = async () => (await query<{ status: string }>("select status from shop.orders where razorpay_order_id = 'order_1'"))[0].status;
  // Spaces matter: the signature covers the exact text
  const body = '{ "event": "order.paid",  "payload": { "order": { "entity": { "id": "order_1" } }, "payment": { "entity": { "id": "pay_1" } } } }';
  const sign = (text: string) => createHmac("sha256", "hook-secret").update(text).digest("hex");
  const hook = (signature: string) => send("/api/payments/webhook", { body, headers: { "x-razorpay-signature": signature } });
  for (const signature of ["", "00", sign(body + " ")]) assert.equal((await hook(signature)).status, 400);
  assert.equal(await status(), "pending");
  assert.equal((await hook(sign(body))).status, 200);
  assert.equal((await hook(sign(body))).status, 200, "Razorpay may send it twice");
  assert.equal(await status(), "paid");
});

test("the browser's payment check needs Razorpay's signature", async () => {
  Object.assign(process.env, { RAZORPAY_KEY_ID: "rzp_test_x", RAZORPAY_KEY_SECRET: "pay-secret" });
  try {
    await saveOrder({ status: "pending", total: 499, shipping: 0, lines: [], buyer: { ...emptyBuyer, ...buyer }, needsShipping: false, razorpayOrderId: "order_2" });
    const check = (signature: string) => send("/api/payments/verify", { body: { razorpay_order_id: "order_2", razorpay_payment_id: "pay_2", razorpay_signature: signature } });
    assert.equal((await check("00")).status, 400);
    assert.deepEqual((await check(createHmac("sha256", "pay-secret").update("order_2|pay_2").digest("hex"))).json(), { ok: true });
  } finally {
    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;
  }
});

test("the catalogue is public and never holds course links", async () => {
  await query("update shop.products set access_url = 'https://course.example/secret'");
  const res = await send("/api/catalog?brand=rainbow");
  assert.ok(res.status === 200 && !res.text.includes("course.example"));
  assert.match(res.json().products[0].image, /^https:\/\/shop\.example\/products\//);
  assert.match(String(res.headers["cache-control"]), /^public/);
  assert.equal((await send("/api/catalog?brand=toString")).status, 400);
});

test("broken requests get a clear answer", async () => {
  assert.equal((await shop("/api/customer/logout", "{broken")).status, 200);
  assert.deepEqual([(await send("/nope")).status, (await send("/nope")).json()], [404, { error: "Not found." }]);
  assert.equal((await shop("/api/customer/profile", { name: "x".repeat(1_100_000) })).status, 413);
  assert.equal((await me("made-up")).status, 401);
});

test("the cart needs the shop key and a login, and is the same on every website", async () => {
  const { cookie, back, swap } = await join("rainbow", "cart@example.com");
  const { token } = (await swap(codeIn(back))).json();
  assert.equal((await send("/api/customer/cart/add", { body: { id: "RH-QUEST" }, headers: { authorization: `Bearer ${token}` } })).status, 403);
  assert.equal((await shop("/api/customer/cart/add", { id: "RH-QUEST" })).status, 401);
  assert.equal((await shop("/api/customer/cart/add", { id: "RH-QUEST" }, token)).status, 200);
  const next = visit("siddhi");
  const quiet = await send(`/sso/authorize?${next.query}`, { headers: { cookie } });
  const other = (await next.swap(codeIn(quiet.to))).json().token;
  const cart = await send("/api/customer/cart", { headers: { "x-shop-key": "test-key", authorization: `Bearer ${other}` } });
  assert.deepEqual(cart.json().items.map((p: { id: string }) => p.id), ["RH-QUEST"]);
});
