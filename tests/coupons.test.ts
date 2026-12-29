import assert from "node:assert/strict";
import { test } from "node:test";
import { query } from "../src/server/db/client.ts";
import { shopCatalog } from "../src/server/services/catalog.ts";
import { checkoutByToken, enterCheckout, startCheckout } from "../src/server/services/checkouts.ts";
import { allCoupons, applyCoupon, couponOf, deleteCoupon, findCoupon, saveCoupon, type SavedCoupon } from "../src/server/services/coupons.ts";
import { finishedOrder, listOrders, markPaid, saveOrder } from "../src/server/services/orders.ts";
import { indianDay, readRange, salesReport } from "../src/server/services/reports.ts";
import { emptyBuyer } from "../src/shared/buyer.ts";
import { couponDiscount, offersFor, priceOrder, resolveItems, type OrderLine } from "../src/shared/pricing.ts";

process.env.LOCAL_DB_DIR = "memory://";
process.env.RAZORPAY_KEY_ID = "rzp_test_x";
process.env.RAZORPAY_KEY_SECRET = "secret";
delete process.env.DATABASE_URL;

const base: SavedCoupon = { code: "SAVE10", brand: "", kind: "percent", amount: 10, minOrder: 0, endsOn: "", maxUses: null, active: true };
const line = (id: string, brand: "rainbow" | "siddhi", price: number): OrderLine => ({ id, name: id, brand, price, isBump: false });
const lines = [line("A", "rainbow", 333), line("B", "siddhi", 299), line("C", "siddhi", 1)];

async function checkout(ids: string[]) {
  const token = (await enterCheckout(await startCheckout("rainbow", ids, "")))!;
  return () => checkoutByToken(token).then((c) => c!);
}
async function buy(read: Awaited<ReturnType<typeof checkout>>, razorpayOrderId: string) {
  const c = await read();
  const { products, bumps, shippingFee } = await shopCatalog();
  const items = resolveItems(c.items, products);
  await saveOrder({ ...priceOrder(items, offersFor(items, bumps, products), ["BUMP-WELLBEING-30", "BUMP-QUEST"], shippingFee, await couponOf(c)), buyer: { ...emptyBuyer, name: "A", email: "a@example.com", phone: "1234567" }, status: "pending", razorpayOrderId, checkoutId: c.id });
}

test("the shares of a coupon always add up and never pass a price", () => {
  for (let amount = 1; amount <= 90; amount++) {
    const { lines: shared, discount } = couponDiscount(lines, { ...base, amount });
    assert.equal(discount, Math.round(6.33 * amount));
    assert.equal(shared.reduce((n, l) => n + l.discount!, 0), discount);
    assert.ok(shared.every((l) => l.discount! >= 0 && l.discount! <= l.price));
  }
  const all = couponDiscount(lines, { ...base, kind: "rupees", amount: 5000 });
  assert.equal(all.discount, 632, "₹1 is left to pay");
});

test("a coupon for one website leaves the other alone", () => {
  const only = couponDiscount(lines, { ...base, brand: "siddhi", amount: 50 });
  assert.deepEqual([only.discount, only.lines[0].discount], [150, undefined]);
  assert.match(couponDiscount([lines[0]], { ...base, brand: "siddhi" }).couponNeeds, /only for Siddhi Buddhi/);
  const small = couponDiscount(lines, { ...base, brand: "siddhi", minOrder: 301 });
  assert.equal(small.discount, 0);
  assert.match(small.couponNeeds, /₹301 or more/);
});

test("mistakes in the admin are refused", async () => {
  await assert.rejects(saveCoupon({ ...base, code: "a b" }, true), /3 to 20/);
  await assert.rejects(saveCoupon({ ...base, amount: 91 }, true), /1 to 90/);
  await assert.rejects(saveCoupon({ ...base, endsOn: "2027-02-31" }, true), /last day/);
  await assert.rejects(saveCoupon({ ...base, code: "NEVER" }, false), /no longer exists/);
  assert.equal(await saveCoupon({ ...base, code: " save10 " }, true), "SAVE10");
  await assert.rejects(saveCoupon(base, true), /already exists/);
});

test("ended, hidden and unknown codes don't work", async () => {
  assert.equal((await findCoupon(" save10", 0)).amount, 10);
  await saveCoupon({ ...base, endsOn: indianDay() }, false);
  await findCoupon("SAVE10", 0); // the last day still counts
  await saveCoupon({ ...base, endsOn: indianDay(Date.now() - 86_400_000) }, false);
  await assert.rejects(findCoupon("SAVE10", 0), /has ended/);
  assert.equal((await allCoupons())[0].ended, true);
  await saveCoupon({ ...base, active: false }, false);
  await assert.rejects(findCoupon("SAVE10", 0), /isn’t valid/);
  await assert.rejects(findCoupon("NOPE", 0), /isn’t valid/);
  await saveCoupon(base, false);
});

test("a paid coupon order is saved, limited and counted once", async () => {
  await saveCoupon({ ...base, maxUses: 1 }, false);
  const mine = await checkout(["SB-TAMIL-L1"]), other = await checkout(["SB-YAMA"]);
  await applyCoupon(await mine(), "save10");
  await buy(mine, "order_1");
  await buy(mine, "order_2"); // closed the payment window and tried again
  assert.ok(await couponOf(await mine()), "a buyer doesn't block themselves");
  await assert.rejects(applyCoupon(await other(), "SAVE10"), /fully used/, "held while someone pays");
  await query("update shop.orders set created_at = now() - interval '31 minutes'");
  await query("update shop.coupons set created_at = now() - interval '1 hour'");
  await applyCoupon(await other(), "SAVE10");

  const id = (await mine()).id;
  await markPaid("order_2", "pay_2");
  assert.equal(await couponOf(await other()), null, "used up meanwhile");
  assert.equal((await other()).coupon, "", "and taken off");

  const order = (await finishedOrder(id))!;
  const full = order.lines.reduce((n, l) => n + l.price, 0);
  assert.deepEqual([order.coupon, order.discount, order.total], ["SAVE10", Math.round(full / 10), full - Math.round(full / 10)]);
  const report = await salesReport("paid", readRange(""));
  assert.equal(report.revenue, order.total, "sales are after the coupon");
  assert.ok(report.rainbow > 0 && report.siddhi > 0);
  assert.equal(report.products.reduce((n, p) => n + p.revenue, 0), order.total);
  const [saved] = await allCoupons();
  assert.deepEqual([saved.used, saved.given], [1, order.discount]);
  assert.equal((await listOrders({ status: "paid", search: "save10" })).count, 1);

  await deleteCoupon("SAVE10");
  await saveCoupon({ ...base, maxUses: 1 }, true);
  assert.equal((await allCoupons())[0].used, 0, "a code made again starts at zero");
});

test("codes can't be guessed", async () => {
  const mine = await checkout(["SB-YAMA"]);
  for (let i = 0; i < 8; i++) await assert.rejects(applyCoupon(await mine(), `TRY${i}`), /isn’t valid/);
  await assert.rejects(applyCoupon(await mine(), "SAVE10"), /Too many tries/);
  assert.equal(await applyCoupon(await mine(), ""), null, "taking a code off always works");
});
