import { checkBuyer, readBuyer } from "../../shared/buyer.ts";
import { offersFor, priceOrder, resolveItems } from "../../shared/pricing.ts";
import { UserError } from "../errors.ts";
import { rememberBuyer } from "./addresses.ts";
import { shopCatalog } from "./catalog.ts";
import type { Checkout } from "./checkouts.ts";
import { couponOf } from "./coupons.ts";
import { finishedOrder, saveOrder } from "./orders.ts";
import { createRazorpayOrder, orderNotes, razorpayKeys } from "./razorpay.ts";

/** An order we didn't take, with extra details for the checkout page. */
export class Refusal extends UserError {
  readonly more: Record<string, unknown>;
  constructor(status: number, message: string, more: Record<string, unknown> = {}) {
    super(message, status);
    this.more = more;
  }
}

/** Prices the cart saved for this checkout. The browser only says what was taken out and which offers were ticked. */
export async function placeOrder(checkout: Checkout, body: Record<string, unknown>) {
  if (await finishedOrder(checkout.id)) throw new Refusal(409, "This order is already complete. Please refresh the page to see it.");

  const { products, bumps, shippingFee } = await shopCatalog();
  const asked = Array.isArray(body.items) ? body.items : [];
  const items = resolveItems(checkout.items.filter((id) => asked.includes(id)), products);
  if (!items.length) throw new Refusal(400, "Your order is empty.");

  const ticked = Array.isArray(body.bumps) ? body.bumps.filter((b): b is string => typeof b === "string") : [];
  // Only a code that was accepted for this checkout, and that this page is showing
  const shown = !!checkout.coupon && body.coupon === checkout.coupon;
  const coupon = shown ? await couponOf(checkout) : null;
  if (shown && !coupon) throw new Refusal(409, `The coupon ${checkout.coupon} has ended or been fully used, so we took it off. Please check the new total. Nothing was charged.`, { couponEnded: true });
  const { lines, needsShipping, shipping, total, discount, coupon: usedCode } = priceOrder(items, offersFor(items, bumps, products), ticked, shippingFee, coupon);
  // The client may have edited a price while this page was open
  if (body.shownTotal !== total) throw new Refusal(409, "Prices have just been updated. Please refresh the page to see the new total. Nothing was charged.");

  const buyer = readBuyer(body.buyer);
  const errors = checkBuyer(buyer, needsShipping);
  if (Object.keys(errors).length) throw new Refusal(422, "Please check your details.", { errors });

  const details = { lines, needsShipping, shipping, total, discount, coupon: usedCode, buyer, checkoutId: checkout.id, brand: checkout.brand, customerId: checkout.customer?.id };
  if (checkout.customer) await rememberBuyer(checkout.customer.id, buyer, needsShipping && body.saveAddress === true);
  const keys = razorpayKeys();
  if (!keys) {
    await saveOrder({ ...details, status: "demo", razorpayOrderId: null });
    return { demo: true, total };
  }
  const { name, email, phone } = buyer;
  const payment = await createRazorpayOrder(keys, { rupees: total, notes: orderNotes(lines.map((l) => l.id), { name, email, phone }) });
  await saveOrder({ ...details, status: "pending", razorpayOrderId: payment.id });
  return { demo: false, total, keyId: keys.id, orderId: payment.id, amount: payment.amount };
}
