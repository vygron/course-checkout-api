import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { query } from "../src/server/db/client.ts";
import { shopCatalog, siteCatalog } from "../src/server/services/catalog.ts";
import { checkPassword, customerByToken, finishReset, register, requestReset, startSession } from "../src/server/services/customers.ts";
import { sendOrderEmail, sendPostedEmail, sendResetEmail } from "../src/server/services/emails.ts";
import { markPaid, markPosted, saveOrder } from "../src/server/services/orders.ts";
import { savePolicy } from "../src/server/services/policies.ts";
import { emptyBuyer } from "../src/shared/buyer.ts";
import { GAP, policyDraft, policyKinds } from "../src/shared/policies.ts";
import { priceOrder, resolveItems } from "../src/shared/pricing.ts";

const signUp = async (input: Parameters<typeof register>[0]) => startSession(await register(input));
const logIn = async (email: string, password: string) => startSession(await checkPassword(email, password));

process.env.LOCAL_DB_DIR = "memory://";
delete process.env.DATABASE_URL;

type Sent = { from: string; to: string[]; subject: string; html: string; text: string };
let sent: Sent[] = [];
let answer = 200;
globalThis.fetch = (async (_url: string, init: RequestInit) => {
  if (answer === 200) sent.push(JSON.parse(String(init.body)));
  return new Response("{}", { status: answer });
}) as typeof fetch;

beforeEach(() => {
  sent = [];
  answer = 200;
  Object.assign(process.env, { RESEND_API_KEY: "test", EMAIL_FROM_RAINBOW: "orders@rainbow.example", EMAIL_FROM_SIDDHI: "orders@siddhi.example" });
});

async function paidOrder(id: string, items: string[], name = "Asha") {
  const { products, shippingFee } = await shopCatalog();
  await saveOrder({ ...priceOrder(resolveItems(items, products), [], [], shippingFee), brand: "siddhi", buyer: { ...emptyBuyer, name, email: "a@example.com", phone: "1234567", address: "1 Road", city: "Pune", state: "MH", pin: "411001" }, status: "pending", razorpayOrderId: id });
  return (await markPaid(id, "pay_" + id))!;
}

test("the order email goes out once, with the paid links", async () => {
  await query("update shop.products set access_url = 'https://files.example/yama?a=1&b=2' where id = 'SB-YAMA'");
  const id = await paidOrder("e1", ["SB-YAMA"], "<b>Asha</b>");
  const results = await Promise.all([sendOrderEmail(id), sendOrderEmail(id)]);
  assert.deepEqual(results.sort(), [false, true]);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].from, "Siddhi Buddhi <orders@siddhi.example>");
  assert.match(sent[0].text, /files\.example\/yama\?a=1&b=2/);
  assert.ok(!sent[0].html.includes("<b>Asha")); // what buyers type is never HTML
  assert.equal(await sendOrderEmail(id, true), true);
});

test("a failed email can be sent later, and unpaid orders get none", async () => {
  const id = await paidOrder("e2", ["SB-YAMA"]);
  answer = 500;
  await assert.rejects(sendOrderEmail(id), /answered 500/);
  answer = 200;
  assert.equal(await sendOrderEmail(id), true);
  await query("update shop.orders set status = 'pending', emailed_at = null where id = $1", [id]);
  assert.equal(await sendOrderEmail(id), false);
});

test("the posted email is for the first time only", async () => {
  const id = await paidOrder("e3", ["SB-BIBLE"]);
  assert.equal(await markPosted(id, "IN123"), true);
  assert.equal(await markPosted(id, "IN999"), false);
  await sendPostedEmail(id);
  assert.match(sent[0].text, /IN123/);
});

test("without the settings nothing is sent", async () => {
  const id = await paidOrder("e4", ["SB-YAMA"]);
  delete process.env.RESEND_API_KEY;
  assert.equal(await sendOrderEmail(id), false);
  await assert.rejects(requestReset("siddhi", "a@example.com"), /aren’t available yet/);
});

test("forgot password: works once, logs out other devices", async () => {
  const old = await signUp({ name: "Asha", email: "asha@example.com", password: "the old password" });
  assert.equal(await requestReset("rainbow", "nobody@example.com"), null);
  const reset = (await requestReset("rainbow", "Asha@example.com"))!;
  await sendResetEmail(reset);
  assert.match(sent[0].text, new RegExp(`/sso/reset\\?brand=rainbow&token=${reset.token}`));
  await assert.rejects(finishReset(reset.token, "short"), /10 characters/);
  const token = await startSession(await finishReset(reset.token, "a brand new one"));
  assert.equal((await customerByToken(token))?.email, "asha@example.com");
  assert.equal(await customerByToken(old), null);
  await assert.rejects(finishReset(reset.token, "a brand new one"), /expired or was already used/);
  await assert.rejects(logIn("asha@example.com", "the old password"), /don’t match/);
  await logIn("asha@example.com", "a brand new one");
});

test("forgot password: old links and too many requests are refused", async () => {
  await signUp({ name: "Meera", email: "meera@example.com", password: "the old password" });
  const reset = (await requestReset("siddhi", "meera@example.com"))!;
  await query("update shop.password_resets set expires_at = now() - interval '1 minute'");
  await assert.rejects(finishReset(reset.token, "a brand new one"), /expired/);
  await requestReset("siddhi", "meera@example.com");
  await requestReset("siddhi", "meera@example.com");
  await assert.rejects(requestReset("siddhi", "meera@example.com"), /Too many tries/);
});

test("policy pages: only finished pages reach the website", async () => {
  for (const kind of policyKinds) assert.ok(policyDraft("siddhi", kind, 80).length > 100);
  const draft = policyDraft("rainbow", "terms", 80);
  assert.match(draft, GAP);
  await assert.rejects(savePolicy("rainbow", "terms", draft, true), /Please fill in \[/);
  await savePolicy("rainbow", "terms", draft, false);
  assert.deepEqual((await siteCatalog("rainbow", "")).policies, []);
  await savePolicy("rainbow", "terms", "Our terms.", true);
  assert.equal((await siteCatalog("rainbow", "")).policies[0].text, "Our terms.");
  assert.deepEqual((await siteCatalog("siddhi", "")).policies, []);
  await assert.rejects(savePolicy("rainbow", "other", "x", true), /Unknown page/);
});
