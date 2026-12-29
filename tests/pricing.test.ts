import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { bumps } from "../src/server/db/seed/bumps.ts";
import { products } from "../src/server/db/seed/products.ts";
import { checkBuyer, emptyBuyer, readBuyer } from "../src/shared/buyer.ts";
import { offersFor, priceOrder, resolveItems } from "../src/shared/pricing.ts";
import { isRealPayment, isRealWebhook, orderNotes } from "../src/server/services/razorpay.ts";

const SHIPPING = 80;
const ids = (list: { id: string }[]) => list.map((x) => x.id);
const findProduct = (id: string) => products.find((p) => p.id === id);
const cart = (list: string) => resolveItems(list.split(","), products);
const bumpIds = (list: string) => offersFor(cart(list), bumps, products).map((o) => o.bump.id);
const total = (list: string, ticked: string[] = []) => priceOrder(cart(list), offersFor(cart(list), bumps, products), ticked, SHIPPING).total;

test("product list is sound", () => {
  assert.equal(products.length, 29);
  assert.equal(new Set(ids(products)).size, 29);
  for (const p of products) {
    assert.match(p.id, /^(RH|SB)-[A-Z0-9-]+$/);
    assert.ok(Number.isInteger(p.price) && p.price > 0, p.id);
    assert.match(p.image, /^\/products\/[a-z0-9-]+\.webp$/); // the files are in the checkout website
    for (const i of p.includes ?? []) assert.ok(findProduct(i));
  }
});

test("every bump offers a real product and can be triggered", () => {
  for (const b of bumps) {
    assert.ok(findProduct(b.offer), b.id);
    assert.ok(b.price <= findProduct(b.offer)!.price, b.id);
    for (const rule of b.showWith) assert.ok(rule.endsWith("*") || findProduct(rule), rule);
  }
});

test("cart links ignore unknown, repeated and included items", () => {
  assert.deepEqual(ids(cart("sb-gita-12, SB-GITA-12,NOPE,,SB-YAMA")), ["SB-GITA-12", "SB-YAMA"]);
  assert.deepEqual(ids(cart("RH-QUEST,RH-BUNDLE,RH-SISTERS")), ["RH-BUNDLE"]);
  assert.deepEqual(cart(""), []);
});

test("bumps skip what the buyer already has", () => {
  assert.deepEqual(bumpIds("RH-BUNDLE"), ["BUMP-AYURVEDA", "BUMP-PLATE"]);
  assert.deepEqual(bumpIds("SB-TAMIL-L1"), ["BUMP-WELLBEING-30", "BUMP-QUEST"]);
  assert.ok(!bumpIds("SB-TAMIL-L1,RH-BUNDLE").includes("BUMP-QUEST"));
  assert.deepEqual(bumpIds("SB-WELLBEING-30"), ["BUMP-YAMA"]);
});

test("totals", () => {
  assert.equal(total("RH-BUNDLE", []), 4999);
  assert.equal(total("RH-BUNDLE", ["BUMP-AYURVEDA", "BUMP-PLATE"]), 7297);
  assert.equal(total("SB-TAMIL-L1,SB-GITA-12", []), 6487);
  assert.equal(total("SB-BIBLE,SB-SPEAK-HEART", []), 698 + SHIPPING);
  assert.equal(total("SB-GITA-12", ["BUMP-PLATE"]), 499, "a bump not offered can't be claimed");
});

test("buyer details", () => {
  const good = readBuyer({ name: "Test Buyer", email: "t@example.com", email2: "T@example.com", phone: "+91 99999 99999", extra: 1 });
  assert.deepEqual(checkBuyer(good, false), {});
  assert.deepEqual(Object.keys(checkBuyer(good, true)), ["address", "city", "state", "pin"]);
  assert.equal(Object.keys(checkBuyer(emptyBuyer, false)).length, 4);
  assert.deepEqual(readBuyer(null), emptyBuyer);
});

test("only a correctly signed payment is accepted", () => {
  const sig = createHmac("sha256", "secret").update("order_1|pay_1").digest("hex");
  assert.ok(isRealPayment("order_1", "pay_1", sig, "secret"));
  assert.ok(!isRealPayment("order_2", "pay_1", sig, "secret"));
  assert.ok(!isRealPayment("order_1", "pay_1", "nonsense", "secret"));
  const hook = createHmac("sha256", "hook").update("{}").digest("hex");
  assert.ok(isRealWebhook("{}", hook, "hook") && !isRealWebhook("{ }", hook, "hook"));
});

test("a cart of everything fits Razorpay's note limits", () => {
  const all = ids(resolveItems(ids(products), products));
  const notes = orderNotes(all, { name: "a", email: "b", phone: "c", address: "d", city: "e", state: "f", pin: "g" });
  assert.ok(Object.keys(notes).length <= 15);
  assert.ok(Object.values(notes).every((v) => v.length <= 256));
  assert.equal(Object.entries(notes).filter(([k]) => k.startsWith("items")).map(([, v]) => v).join(","), all.join(","));
});
