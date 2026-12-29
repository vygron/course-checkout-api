import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyBuyer } from "../src/shared/buyer.ts";
import { allProducts, allTestimonials, forShop, getSettings, savePreviewLinks, shopCatalog, siteCatalog } from "../src/server/services/catalog.ts";
import { query } from "../src/server/db/client.ts";
import { offersFor, priceOrder, resolveItems } from "../src/shared/pricing.ts";
import { accessLinks, listOrders, markPaid, markPosted, saveOrder } from "../src/server/services/orders.ts";
import { readRange, salesReport, toBuckets } from "../src/server/services/reports.ts";
import { listAddresses, rememberBuyer, removeAddress, saveAddress } from "../src/server/services/addresses.ts";
import { hashPassword, passwordMatches } from "../src/server/auth/passwords.ts";

process.env.LOCAL_DB_DIR = "memory://";
delete process.env.DATABASE_URL;

const buyer = { ...emptyBuyer, name: "O'Neil; drop table", email: "t@example.com", phone: "123" };
async function order(cart: string[], ticked: string[], razorpayOrderId: string) {
  const { products, bumps, shippingFee } = await shopCatalog();
  const items = resolveItems(cart, products);
  await saveOrder({ ...priceOrder(items, offersFor(items, bumps, products), ticked, shippingFee), buyer, status: "pending", razorpayOrderId });
}

test("a new database starts with the landing pages' content", async () => {
  const products = await allProducts();
  assert.equal(products.length, 29);
  assert.ok(products.every((p) => p.description));
  assert.equal((await allTestimonials()).length, 34);
  assert.equal((await getSettings()).shippingFee, 80);
});

test("shoppers never receive delivery links", async () => {
  await query("update shop.products set access_url = 'https://secret.example/quest' where id = 'RH-QUEST'");
  assert.ok(!JSON.stringify(await shopCatalog()).includes("secret.example"));
  assert.ok(!("accessUrl" in forShop((await allProducts())[0])));
});

test("only paid orders count, unlock links, and rank best sellers", async () => {
  await order(["RH-BUNDLE"], ["BUMP-AYURVEDA"], "order_a");
  await order(["SB-YAMA"], [], "order_b");
  await order(["RH-BUNDLE"], [], "order_c");
  assert.deepEqual((await salesReport("paid", readRange(""))).products, []);
  const { orders: [pending] } = await listOrders({ status: "pending" });
  assert.deepEqual(await accessLinks(pending.id), []);

  const id = await markPaid("order_a", "pay_a");
  assert.equal(await markPaid("order_a", "pay_a"), id, "the webhook may repeat it");
  await markPaid("order_b", "pay_b");
  await markPaid("order_c", "pay_c");
  assert.equal(await markPaid("unknown", "pay_x"), undefined);
  assert.deepEqual(await accessLinks(id!), [{ name: "The Rainbow Lotus Quest", url: "https://secret.example/quest" }], "bundle gives its parts");

  const report = await salesReport("paid", readRange(""));
  assert.equal(report.orders, 3);
  assert.equal(report.revenue, 5298 + 299 + 4999);
  assert.deepEqual([report.rainbow, report.siddhi, report.withBump], [10297, 299, 1]);
  const siddhi = await salesReport("paid", readRange(""), "siddhi");
  assert.deepEqual([siddhi.revenue, siddhi.orders, siddhi.rainbow, siddhi.products.length], [299, 1, 0, 1]);
  assert.deepEqual([report.products[0].id, report.products[0].sold], ["RH-BUNDLE", 2]);
  assert.equal((await listOrders({ status: "paid" })).orders[0].name, buyer.name);
});

test("hidden products can't be bought or offered", async () => {
  await query("update shop.products set active = false where id in ('SB-YAMA', 'RH-PLATE')");
  const { products, bumps } = await shopCatalog();
  assert.deepEqual(resolveItems(["SB-YAMA"], products), []);
  assert.ok(!offersFor(resolveItems(["RH-QUEST"], products), bumps, products).some((o) => o.product.id === "RH-PLATE"));
});

test("passwords", async () => {
  const stored = await hashPassword("correct horse");
  assert.ok(!stored.includes("correct"));
  assert.ok(await passwordMatches("correct horse", stored));
  assert.ok(!(await passwordMatches("wrong", stored)));
});

test("the landing page catalogue has categories and offer prices, but no delivery links", async () => {
  const siddhi = await siteCatalog("siddhi", "https://shop.example");
  assert.deepEqual(new Set(siddhi.products.map((p) => p.category)), new Set(["language", "spiritual", "wellbeing"]));
  assert.equal(siddhi.products.filter((p) => p.category === "spiritual").length, 12);
  assert.ok(siddhi.products.every((p) => p.image.startsWith("https://shop.example/")));
  const rainbow = await siteCatalog("rainbow", "https://shop.example");
  assert.equal(rainbow.products.find((p) => p.id === "RH-AYURVEDA")?.offerPrice, 299);
  const offer = rainbow.offers.find((o) => o.product === "RH-AYURVEDA")!;
  assert.deepEqual([offer.price, offer.regularPrice, offer.showWith.includes("RH-QUEST")], [299, 333, true]);
  assert.ok(siddhi.offers.every((o) => o.showWith.every((id) => id.startsWith("SB-"))));
  assert.ok(!JSON.stringify(rainbow).includes("secret.example"));
});

test("the dashboard compares months in Indian time", async () => {
  const today = "2026-12-28";
  const now = readRange("", today);
  assert.deepEqual([now.key, now.from, now.to], ["2026-12", "2026-12-01", "2027-01-01"]);
  assert.deepEqual([now.before!.from, now.before!.to], ["2026-11-01", "2026-11-29"], "only the same days of last month");
  assert.equal(readRange("", "2026-03-31").before!.to, "2026-03-01", "a shorter month ends at its last day");
  assert.deepEqual([readRange("2026-11", today).from, readRange("2026-11", today).to], ["2026-11-01", "2026-12-01"]);
  for (const nonsense of ["2027-05", "2026-13", "' or 1=1", "1990-01"]) assert.equal(readRange(nonsense, today).key, "2026-12");

  const rows = [
    { day: "2026-12-05", brand: null, revenue: 150, orders: 1 },
    { day: "2026-12-05", brand: "rainbow" as const, revenue: 100, orders: 1 },
    { day: "2026-12-05", brand: "siddhi" as const, revenue: 50, orders: 1 },
  ];
  const days = toBuckets(rows, now);
  assert.equal(days.length, 31);
  assert.deepEqual([days[4].rainbow, days[4].siddhi, days[4].orders], [100, 50, 1], "a mixed order counts once");
  assert.equal(toBuckets(rows, readRange("year", today)).length, 12);

  for (const asked of ["", "year", "all"]) {
    const report = await salesReport("paid", readRange(asked));
    assert.equal(report.buckets.reduce((sum, b) => sum + b.rainbow + b.siddhi, 0), report.revenue, `the graph adds up for ${asked || "this month"}`);
    assert.equal(report.products.reduce((sum, p) => sum + p.revenue, 0), report.revenue, `the products add up for ${asked || "this month"}`);
  }
});

test("an account keeps delivery addresses, always with one default", async () => {
  const [{ id }] = await query<{ id: number }>("insert into shop.customers (name, email) values ('A', 'a@example.com') returning id");
  const [{ id: other }] = await query<{ id: number }>("insert into shop.customers (name, email) values ('B', 'b@example.com') returning id");
  const home = { address: "1 Lake Road", city: "Pune", state: "Maharashtra", pin: "411001" };
  await assert.rejects(saveAddress(id, { ...home, pin: "12" }), /PIN/);
  await saveAddress(id, home);
  await saveAddress(id, { ...home, address: "2 Hill Road", label: "Work", isDefault: true });
  let saved = await listAddresses(id);
  assert.deepEqual(saved.map((a) => [a.label, a.isDefault]), [["Work", true], ["Home", false]]);
  await assert.rejects(saveAddress(other, { ...home, id: saved[0].id }), /no longer/, "never someone else's");
  await removeAddress(other, saved[0].id);
  assert.equal((await listAddresses(id)).length, 2);
  await removeAddress(id, saved[0].id);
  saved = await listAddresses(id);
  assert.deepEqual(saved.map((a) => [a.label, a.isDefault]), [["Home", true]]);
  await rememberBuyer(id, { ...buyer, ...home }, true);
  assert.equal((await listAddresses(id)).length, 1, "the same address is not kept twice");
});

test("printed books wait to be posted, and only those", async () => {
  const { products } = await shopCatalog();
  const book = products.find((p) => p.format === "Printed book")!;
  await order([book.id], [], "order_book");
  assert.equal((await listOrders({ status: "post" })).count, 0, "not before it is paid");
  await markPaid("order_book", "pay_book");
  const { orders: [waiting], count } = await listOrders({ status: "post" });
  assert.equal(count, 1);
  await markPosted(waiting.id, "TRACK1");
  assert.equal((await listOrders({ status: "post" })).count, 0);
  const { orders } = await listOrders({ search: "pay_book" });
  assert.deepEqual([orders.length, orders[0].tracking], [1, "TRACK1"]);
  assert.ok(orders[0].posted_at);
});

test("orders are found by month, website and text", async () => {
  const month = readRange("").key;
  assert.equal((await listOrders({ status: "paid", month })).count, 4);
  assert.equal((await listOrders({ month: "2020-01" })).count, 0);
  assert.ok((await listOrders({ status: "paid", site: "rainbow" })).orders.every((o) => o.items.some((i) => i.brand === "rainbow")));
  assert.equal((await listOrders({ search: "100%_no" })).count, 0);
});

test("preview links reach the landing pages", async () => {
  await savePreviewLinks([{ id: "RH-QUEST", youtube: "https://youtu.be/new-preview", instagram: "" }]);
  const product = (await siteCatalog("rainbow", "https://shop.example")).products.find((p) => p.id === "RH-QUEST");
  assert.ok(JSON.stringify(product).includes("new-preview"));
});
