import assert from "node:assert/strict";
import { after, test } from "node:test";
import sharp from "sharp";

Object.assign(process.env, { NODE_ENV: "test", LOCAL_DB_DIR: "memory://", SHOP_API_KEY: "test-key", API_URL: "https://login.example", CHECKOUT_URL: "https://shop.example", ADMIN_SETUP_CODE: "first-code" });
for (const name of ["DATABASE_URL", "RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RESEND_API_KEY"]) delete process.env[name];

const { createApp } = await import("../src/create-app.ts");
const { AdminController } = await import("../src/routes/admin.controller.ts");
const { AdminFormsController } = await import("../src/routes/admin-forms.controller.ts");
const { query } = await import("../src/server/db/client.ts");
const { customerByToken, register, startSession } = await import("../src/server/services/customers.ts");
const { issueCode, startSso } = await import("../src/server/services/sso.ts");

const app = await createApp();
await app.init();
await app.getHttpAdapter().getInstance().ready();
after(() => app.close());

const head = (token = "", key = "test-key") => ({ "x-shop-key": key, ...(token && { authorization: `Bearer ${token}` }) });
async function get(path: string, token = "", key?: string) {
  const res = await app.inject({ url: `/api/admin/${path}`, headers: head(token, key) });
  return { status: res.statusCode, json: () => JSON.parse(res.body) };
}
async function form(name: string, fields: Record<string, string> | [string, string][], token = "", key?: string) {
  const res = await app.inject({ method: "POST", url: `/api/admin/forms/${name}`, headers: { ...head(token, key), "content-type": "application/x-www-form-urlencoded" }, payload: new URLSearchParams(fields).toString() });
  return { status: res.statusCode, ...JSON.parse(res.body) } as { status: number; ok?: string; go?: string; error?: string; token: string };
}
const first = { code: "first-code", name: "Raja", email: "raja@example.com", password: "ten letters long" };

test("the first login needs the setup code and can be made once", async () => {
  assert.deepEqual((await get("exists")).json(), { exists: false });
  assert.match((await form("setup", { ...first, code: "guess" })).error!, /setup code/);
  const made = await form("setup", first);
  assert.equal(made.go, "/admin");
  assert.equal((await get("me", made.token)).json().email, "raja@example.com");
  assert.equal((await form("setup", { ...first, email: "second@example.com" })).status, 409);
  assert.deepEqual((await get("exists")).json(), { exists: true });
});
const logIn = async () => (await form("login", first)).token;

test("every admin address needs both the shop key and an admin login", async () => {
  const customer = await startSession(await register({ name: "C", email: "c@example.com", password: "ten letters long" }));
  const paths = (controller: { prototype: object }) => Object.getOwnPropertyNames(controller.prototype).filter((n) => n !== "constructor")
    .map((n) => { const f = (controller.prototype as Record<string, object>)[n]; return [Reflect.getMetadata("path", f) as string, Reflect.getMetadata("method", f) as number] as const; });
  const open = ["api/admin/exists", "api/admin/upload", "media/:id", "setup", "login", "logout"];
  const all = [...paths(AdminController), ...paths(AdminFormsController).map(([p, m]) => [`api/admin/forms/${p}`, m] as const)];
  assert.ok(all.length > 30);
  const token = await logIn();
  for (const [path, method] of all) {
    if (open.includes(path.replace("api/admin/forms/", ""))) continue;
    const ask = async (headers: Record<string, string>) => (await app.inject({ method: method === 1 ? "POST" : "GET", url: `/${path}`, headers })).statusCode;
    assert.equal(await ask(head()), 401, path);
    assert.equal(await ask(head(customer)), 401, `${path} with a customer's login`);
    assert.equal(await ask(head(token, "wrong")), 403, `${path} without the shop key`);
  }
});

test("wrong passwords lock the login, and changing the password logs out other devices", async () => {
  const other = await logIn(), mine = await logIn();
  assert.match((await form("admins/password", { current: "nope", password: "a brand new one" }, mine)).error!, /current password/);
  const changed = await form("admins/password", { current: first.password, password: "a brand new one" }, mine);
  assert.match(changed.ok!, /Password changed/);
  assert.deepEqual([(await get("me", other)).status, (await get("me", mine)).status, (await get("me", changed.token)).status], [401, 401, 200]);
  await form("admins/password", { current: "a brand new one", password: first.password }, changed.token);
  assert.equal((await form("login", { email: first.email, password: "wrong" })).status, 401);
  for (let i = 0; i < 8; i++) await form("login", { email: "x@example.com", password: "wrong" });
  assert.equal((await form("login", { email: "x@example.com", password: "wrong" })).status, 429);
});

test("logins can be added and removed, but never your own", async () => {
  const token = await logIn();
  assert.equal((await form("admins/add", { name: "Mala", email: "mala@example.com", password: "ten letters long" }, token)).go, "/admin/settings?saved=Mala");
  assert.match((await form("admins/add", { name: "Mala", email: "mala@example.com", password: "ten letters long" }, token)).error!, /already has a login/);
  const [me, mala] = (await get("admins", token)).json();
  await form("admins/remove", { id: String(me.id) }, token);
  await form("admins/remove", { id: String(mala.id) }, token);
  assert.deepEqual((await get("admins", token)).json(), [me]);
});

test("products are checked, saved and given an ID", async () => {
  const token = await logIn();
  const fields: Record<string, string> = { brand: "siddhi", category: "wellbeing", name: "New Book!", format: "EBook", price: "₹1,250", image: "/products/deepavali.webp", active: "on" };
  for (const [change, problem] of [[{ price: "12.5" }, /whole number/], [{ regularPrice: "100" }, /higher than/], [{ image: "https://evil.example/x.png" }, /upload the picture/], [{ accessUrl: "javascript:alert(1)" }, /full link/], [{ category: "toString" }, /which Siddhi Buddhi page/]] as const)
    assert.match((await form("products/save", { ...fields, ...change }, token)).error!, problem);
  assert.equal((await form("products/save", fields, token)).go, "/admin/products?saved=New%20Book!");
  await form("products/save", [...Object.entries(fields), ["includes", "SB-YAMA"], ["includes", "SB-SHIVA"], ["includes", "NOPE"]], token);
  const made = (await get("products", token)).json().filter((p: { name: string }) => p.name === "New Book!");
  assert.deepEqual(made.map((p: { id: string; price: number; includes: string[] }) => [p.id, p.price, p.includes]), [["SB-NEW-BOOK", 1250, []], ["SB-NEW-BOOK-2", 1250, ["SB-YAMA", "SB-SHIVA"]]]);
});

test("offers, coupons, testimonials, policies, previews and shipping can be saved", async () => {
  const token = await logIn();
  assert.match((await form("bumps/save", { offer: "SB-YAMA", price: "9999", title: "T", showWith: "SB-*" }, token)).error!, /can’t be higher/);
  assert.equal((await form("bumps/save", { offer: "SB-YAMA", price: "199", title: "Add Yama", showWith: "SB-*", active: "on" }, token)).go, "/admin/bumps?saved=Add%20Yama");
  const bump = (await get("bumps", token)).json().find((b: { title: string }) => b.title === "Add Yama");
  await form("bumps/delete", { id: bump.id }, token);
  assert.ok(!(await get("bumps", token)).json().some((b: { id: string }) => b.id === bump.id));

  assert.match((await form("coupons/save", { code: "BIG", kind: "percent", amount: "95" }, token)).error!, /1 to 90/);
  await form("coupons/save", { code: "diwali20", kind: "percent", amount: "20%", active: "on" }, token);
  assert.equal((await get("coupons", token)).json()[0].code, "DIWALI20");
  await form("coupons/delete", { id: "DIWALI20" }, token);
  assert.deepEqual((await get("coupons", token)).json(), []);

  assert.match((await form("testimonials/save", { brand: "rainbow" }, token)).error!, /description, a picture or a video/);
  assert.ok((await form("testimonials/save", { brand: "rainbow", text: "Lovely", active: "on" }, token)).go);
  assert.match((await form("policies/save", { site: "siddhi", kind: "terms", text: "[your name]", live: "on" }, token)).error!, /Please fill in/);
  await form("policies/save", { site: "siddhi", kind: "terms", text: "விதிமுறைகள் ".repeat(2000), live: "on" }, token);
  assert.ok((await get("policies?site=siddhi", token)).json()[0].text.length > 20_000, "long Tamil text fits");
  assert.ok((await form("previews/save", { site: "siddhi", "youtube:SB-YAMA": "https://youtu.be/x", "instagram:SB-YAMA": "" }, token)).ok);
  assert.ok((await form("shipping/save", { shippingFee: "95" }, token)).ok);
  assert.equal((await get("settings", token)).json().shippingFee, 95);
});

test("dashboard, orders and sales answer with sensible defaults", async () => {
  const token = await logIn();
  const dashboard = (await get("dashboard?month=nonsense&site=nonsense", token)).json();
  assert.deepEqual([dashboard.demo, dashboard.choices.length, dashboard.report.orders, dashboard.latest], [true, 24, 0, []]);
  const orders = (await get("orders?status=nonsense&page=-4&month=1999-01", token)).json();
  assert.deepEqual([orders.filter, orders.page, orders.count], [{ status: "", site: "", month: "", search: "" }, 1, 0]);
  assert.deepEqual((await get("product-sales", token)).json(), { everSold: [], thisMonth: [] });
  assert.ok((await get("attention", token)).json().length > 0);
  assert.ok(!JSON.stringify([(await get("admins", token)).json(), (await get("customers", token)).json()]).includes("password"));
});

test("a password reset by the admin ends the customer's central login", async () => {
  const id = await register({ name: "Asha", email: "asha@example.com", password: "ten letters long" });
  const sso = await startSso(id), session = await startSession(id);
  const answer = await form("customers/password", { id: String(id) }, await logIn());
  assert.match(answer.ok!, /New password for asha@example\.com/);
  assert.equal(await customerByToken(session), null);
  assert.equal(await issueCode({ client: "rainbow", redirectUri: "x", state: "s", challenge: "c" }, sso), null);
});

test("only admins upload pictures, and only pictures", async () => {
  const token = await logIn();
  const upload = async (payload: Buffer, cookie = `shop_admin=${token}`, type = "image/png") => {
    const res = await app.inject({ method: "POST", url: "/api/admin/upload", headers: { "content-type": type, cookie }, payload });
    return { status: res.statusCode, ...JSON.parse(res.body) } as { status: number; url: string };
  };
  const png = await sharp({ create: { width: 2000, height: 1000, channels: 3, background: "#c22a68" } }).png().toBuffer();
  assert.equal((await upload(png, "")).status, 401);
  assert.equal((await upload(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg' width='9' height='9'/>"), undefined, "image/svg+xml")).status, 415);
  assert.equal((await upload(Buffer.from("not a picture"))).status, 415);
  assert.equal((await upload(Buffer.alloc(4 * 1024 * 1024 + 1))).status, 413);
  const { url } = await upload(png);
  const saved = await app.inject({ url });
  assert.deepEqual([saved.headers["content-type"], (await sharp(saved.rawPayload).metadata()).width], ["image/webp", 1400]);
  assert.equal((await app.inject({ url: "/media/nope" })).statusCode, 404);
  assert.equal((await query("select 1 from shop.media")).length, 1);
});
