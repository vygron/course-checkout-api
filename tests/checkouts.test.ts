import assert from "node:assert/strict";
import { test } from "node:test";
import { query } from "../src/server/db/client.ts";
import { shopCatalog } from "../src/server/services/catalog.ts";
import { checkoutByToken, enterCheckout, keepItems, startCheckout } from "../src/server/services/checkouts.ts";
import { logOut, register, startSession } from "../src/server/services/customers.ts";
import { finishedOrder, markPaid, saveOrder } from "../src/server/services/orders.ts";
import { emptyBuyer } from "../src/shared/buyer.ts";
import { priceOrder, resolveItems } from "../src/shared/pricing.ts";

const signUp = async (input: Parameters<typeof register>[0]) => startSession(await register(input));

process.env.LOCAL_DB_DIR = "memory://";
delete process.env.DATABASE_URL;

const open = async (ids: string[], login = "") => (await enterCheckout(await startCheckout("rainbow", ids, login)))!;

test("a ticket opens the checkout once, within a minute", async () => {
  const ticket = await startCheckout("rainbow", ["rh-quest", "NOPE"], "");
  const token = await enterCheckout(ticket);
  const checkout = await checkoutByToken(token!);
  assert.deepEqual([checkout?.brand, checkout?.items, checkout?.customer], ["rainbow", ["RH-QUEST"], null]);
  assert.equal(await enterCheckout(ticket), null, "second use");
  assert.equal(await checkoutByToken(ticket), null, "a ticket is not a login");
  assert.equal(await enterCheckout("made-up"), null);
  assert.equal(await enterCheckout(""), null);

  const late = await startCheckout("rainbow", ["RH-QUEST"], "");
  await query("update shop.checkouts set created_at = now() - interval '61 seconds' where token_hash is null");
  assert.equal(await enterCheckout(late), null, "expired");
});

test("nothing opens without a cookie, or after six hours", async () => {
  assert.equal(await checkoutByToken(""), null);
  assert.equal(await checkoutByToken("made-up"), null);
  const token = await open(["RH-QUEST"]);
  await query("update shop.checkouts set created_at = now() - interval '7 hours'");
  assert.equal(await checkoutByToken(token), null);
});

test("empty carts and unknown websites are refused, and bundles drop what they hold", async () => {
  await assert.rejects(startCheckout("rainbow", ["NOPE"], ""), /empty/);
  await assert.rejects(startCheckout("toString", ["RH-QUEST"], ""), /Unknown website/);
  assert.deepEqual((await checkoutByToken(await open(["RH-QUEST", "RH-BUNDLE"])))!.items, ["RH-BUNDLE"]);
});

test("items can be taken out at the checkout, never added", async () => {
  const token = await open(["RH-QUEST", "RH-PLATE"]);
  await keepItems((await checkoutByToken(token))!, ["RH-PLATE", "SB-YAMA"]);
  assert.deepEqual((await checkoutByToken(token))!.items, ["RH-PLATE"]);
});

test("logging out on the website closes the checkout", async () => {
  const login = await signUp({ name: "Asha", email: "asha@example.com", password: "ten letters long" });
  const token = await open(["RH-QUEST"], login);
  assert.equal((await checkoutByToken(token))!.customer?.name, "Asha");
  await logOut(login);
  assert.equal(await checkoutByToken(token), null);
});

test("the thank-you page appears only for its own checkout, once paid", async () => {
  await query("update shop.products set access_url = 'https://course.example/quest' where id = 'RH-QUEST'");
  const mine = (await checkoutByToken(await open(["RH-QUEST"])))!;
  const other = (await checkoutByToken(await open(["RH-QUEST"])))!;
  const { products, shippingFee } = await shopCatalog();
  await saveOrder({ ...priceOrder(resolveItems(mine.items, products), [], [], shippingFee), buyer: { ...emptyBuyer, name: "A", email: "a@example.com", phone: "1234567" }, status: "pending", razorpayOrderId: "order_1", checkoutId: mine.id });
  assert.equal(await finishedOrder(mine.id), null, "not paid yet");
  await markPaid("order_1", "pay_1");
  const order = (await finishedOrder(mine.id))!;
  assert.deepEqual([order.payment, order.links.length, order.lines[0].id], ["pay_1", 1, "RH-QUEST"]);
  assert.equal(await finishedOrder(other.id), null);
});

test("offers ticked in the cart arrive ticked at the checkout", async () => {
  const token = (await enterCheckout(await startCheckout("rainbow", ["RH-QUEST"], "", ["BUMP-AYURVEDA"])))!;
  const checkout = (await checkoutByToken(token))!;
  assert.deepEqual([checkout.items, checkout.bumps], [["RH-QUEST"], ["BUMP-AYURVEDA"]]);
  await keepItems(checkout, ["RH-QUEST"], []);
  assert.deepEqual((await checkoutByToken(token))!.bumps, []);
});
