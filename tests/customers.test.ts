import assert from "node:assert/strict";
import { test } from "node:test";
import { query } from "../src/server/db/client.ts";
import { shopCatalog } from "../src/server/services/catalog.ts";
import {
  changePassword, checkPassword, customerByToken, customerOrders, hasPassword, listCustomers, logOut, register, resetPassword, startSession,
} from "../src/server/services/customers.ts";
import { markPaid, saveOrder } from "../src/server/services/orders.ts";
import { emptyBuyer } from "../src/shared/buyer.ts";
import { priceOrder, resolveItems } from "../src/shared/pricing.ts";

process.env.LOCAL_DB_DIR = "memory://";
delete process.env.DATABASE_URL;

const signUp = async (input: Parameters<typeof register>[0]) => startSession(await register(input));
const logIn = async (email: string, password: string) => startSession(await checkPassword(email, password));

const asha = { name: "Asha", email: "Asha@Example.com", password: "ten letters long" };
async function order(razorpayOrderId: string, email: string, customerId?: number) {
  const { products, shippingFee } = await shopCatalog();
  await saveOrder({ ...priceOrder(resolveItems(["RH-QUEST"], products), [], [], shippingFee), buyer: { ...emptyBuyer, name: "A", email, phone: "1234567" }, status: "pending", razorpayOrderId, customerId });
}

test("sign up, log in and log out", async () => {
  const first = await signUp(asha);
  assert.equal((await customerByToken(first))?.email, "asha@example.com");
  await assert.rejects(signUp(asha), /already has an account/);
  await assert.rejects(signUp({ ...asha, email: "b@example.com", password: "short" }), /10 characters/);
  await assert.rejects(signUp({ ...asha, email: "nope" }), /valid email/);
  await assert.rejects(logIn(asha.email, "wrong password"), /don’t match/);
  await assert.rejects(logIn("unknown@example.com", "wrong password"), /don’t match/);
  const second = await logIn("ASHA@example.com ", asha.password);
  await logOut(second);
  assert.equal(await customerByToken(second), null);
  assert.ok(await customerByToken(first), "other devices stay logged in");
  assert.equal(await customerByToken(""), null);
});

test("an account shows only its own orders, and links only once paid", async () => {
  await query("update shop.products set access_url = 'https://course.example/quest' where id = 'RH-QUEST'");
  const { id } = (await customerByToken(await logIn(asha.email, asha.password)))!;
  await order("order_mine", "asha@example.com", id);
  await order("order_guest", "asha@example.com"); // same email, not logged in
  await markPaid("order_guest", "pay_guest");
  assert.deepEqual(await customerOrders(id), []);
  await markPaid("order_mine", "pay_mine");
  const orders = await customerOrders(id);
  assert.equal(orders.length, 1);
  assert.deepEqual(orders[0].links, [{ name: "The Rainbow Lotus Quest", url: "https://course.example/quest" }]);
  const [row] = await listCustomers();
  assert.deepEqual([row.orders, row.spent], [1, 2999]);
});

test("changing or resetting a password logs other devices out", async () => {
  const old = await logIn(asha.email, asha.password);
  await assert.rejects(changePassword(old, "wrong", "another long one"), /current password/);
  const fresh = await changePassword(old, asha.password, "another long one");
  assert.equal(await customerByToken(old), null);
  const { id } = (await customerByToken(fresh))!;
  const { password } = await resetPassword(id);
  assert.equal(await customerByToken(fresh), null);
  assert.ok(await logIn(asha.email, password));
});

test("eight wrong passwords lock the login", async () => {
  const email = "locked@example.com";
  await signUp({ ...asha, email });
  for (let i = 0; i < 8; i++) await assert.rejects(logIn(email, "wrong password"), /don’t match/);
  await assert.rejects(logIn(email, asha.password), /wait 15 minutes/);
});

test("an account without a password can add one", async () => {
  const [{ id }] = await query<{ id: number }>("insert into shop.customers (name, email) values ('Meera', 'meera@example.com') returning id");
  assert.equal(await hasPassword(id), false);
  await assert.rejects(logIn("meera@example.com", "anything long"), /don’t match/);
  await changePassword(await startSession(id), "", "added password 1");
  assert.ok(await logIn("meera@example.com", "added password 1"));
});
