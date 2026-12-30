import assert from "node:assert/strict";
import { test } from "node:test";
import { query } from "../src/server/db/client.ts";
import { addToCart, cartOf, removeFromCart } from "../src/server/services/cart.ts";
import { shopCatalog } from "../src/server/services/catalog.ts";
import { register } from "../src/server/services/customers.ts";
import { markPaid, saveOrder } from "../src/server/services/orders.ts";
import { emptyBuyer } from "../src/shared/buyer.ts";
import { priceOrder, resolveItems } from "../src/shared/pricing.ts";

process.env.LOCAL_DB_DIR = "memory://";
delete process.env.DATABASE_URL;

let count = 0;
const customer = () => register({ name: "Asha", email: `asha${++count}@example.com`, password: "ten letters long" });
const ids = async (id: number) => (await cartOf(id, "https://shop.example")).items.map((p) => p.id);

async function order(customerId: number, items: string[], status: "pending" | "demo", razorpayOrderId: string | null) {
  const { products, shippingFee } = await shopCatalog();
  await saveOrder({ ...priceOrder(resolveItems(items, products), [], [], shippingFee), buyer: { ...emptyBuyer, name: "A", email: "a@example.com", phone: "1234567" }, status, razorpayOrderId, customerId });
}

test("products of both websites go in one cart, once each, and only in that customer's", async () => {
  const asha = await customer(), other = await customer();
  await addToCart(asha, "rh-quest");
  await addToCart(asha, "SB-SHIVA");
  await addToCart(asha, "SB-SHIVA");
  const cart = await cartOf(asha, "https://shop.example");
  assert.deepEqual([cart.items.map((p) => p.id), cart.total], [["RH-QUEST", "SB-SHIVA"], 2999 + 333]);
  assert.match(cart.items[0].image, /^https:\/\/shop\.example\//);
  assert.ok(!JSON.stringify(cart).includes("accessUrl"));
  await removeFromCart(other, "SB-SHIVA");
  assert.deepEqual([await ids(asha), await ids(other)], [["RH-QUEST", "SB-SHIVA"], []]);
  await removeFromCart(asha, "RH-QUEST");
  assert.deepEqual(await ids(asha), ["SB-SHIVA"]);
});

test("unknown products and products taken off sale are refused", async () => {
  const asha = await customer();
  await assert.rejects(addToCart(asha, "NOPE"), /isn’t available/);
  await addToCart(asha, "SB-YAMA");
  await query("update shop.products set active = false where id = 'SB-YAMA'");
  assert.deepEqual(await ids(asha), []);
  await assert.rejects(addToCart(asha, "SB-YAMA"), /isn’t available/);
});

test("a bundle replaces what is inside it, also after the bundle is removed", async () => {
  const asha = await customer();
  await addToCart(asha, "RH-QUEST");
  await addToCart(asha, "RH-BUNDLE");
  await addToCart(asha, "RH-SISTERS");
  assert.deepEqual(await ids(asha), ["RH-BUNDLE"]);
  await removeFromCart(asha, "RH-BUNDLE");
  assert.deepEqual(await ids(asha), []);
});

test("buying takes products out of the cart, and a repeated payment message leaves later ones", async () => {
  const asha = await customer();
  for (const id of ["RH-QUEST", "SB-SHIVA"]) await addToCart(asha, id);
  await order(asha, ["RH-QUEST"], "pending", "order_cart");
  assert.equal((await ids(asha)).length, 2, "nothing is paid yet");
  await markPaid("order_cart", "pay_1");
  assert.deepEqual(await ids(asha), ["SB-SHIVA"]);
  await addToCart(asha, "RH-QUEST");
  await markPaid("order_cart", "pay_1");
  assert.deepEqual(await ids(asha), ["SB-SHIVA", "RH-QUEST"]);
  await order(asha, ["SB-SHIVA", "RH-QUEST"], "demo", null);
  assert.deepEqual(await ids(asha), []);
});
