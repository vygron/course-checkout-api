import { Controller, Get, Query, Req, Res, UseGuards } from "@nestjs/common";
import { CHECKOUT_COOKIE } from "../config/cookies.ts";
import { openCheckout } from "../http/checkout-session.ts";
import { Bearer, FieldsOf, PostOk, setCookie, text, type Fields, type Reply, type Request } from "../http/request.ts";
import { ShopKeyGuard } from "../http/shop-key.guard.ts";
import { UserError } from "../server/errors.ts";
import { listAddresses } from "../server/services/addresses.ts";
import { shopCatalog } from "../server/services/catalog.ts";
import { CHECKOUT_HOURS, checkoutByToken, enterCheckout, keepItems, startCheckout } from "../server/services/checkouts.ts";
import { applyCoupon, couponOf } from "../server/services/coupons.ts";
import { emailReady } from "../server/services/emails.ts";
import { finishedOrder } from "../server/services/orders.ts";
import { placeOrder } from "../server/services/place-order.ts";
import { razorpayKeys } from "../server/services/razorpay.ts";
import { resolveItems } from "../shared/pricing.ts";

@Controller()
export class CheckoutController {
  /** Called by a landing page's server when "Checkout" is pressed in its cart. */
  @PostOk("api/checkout/start")
  @UseGuards(ShopKeyGuard)
  async start(@Bearer() token: string, @FieldsOf() body: Fields) {
    return { ticket: await startCheckout(text(body, "brand"), text(body, "items").split(","), token, text(body, "offers").split(",")) };
  }

  /** The only way in: a one-time ticket from a landing page's cart. */
  @Get("checkout/enter")
  async enter(@Query("ticket") ticket: unknown, @Res() reply: Reply) {
    const token = await enterCheckout(typeof ticket === "string" ? ticket : "");
    if (token) setCookie(reply, CHECKOUT_COOKIE, token, CHECKOUT_HOURS * 3600);
    return reply.redirect("/checkout", 303);
  }

  /** What the checkout page shows. Its server sends the browser's checkout cookie as the bearer token. */
  @Get("api/checkout/page")
  @UseGuards(ShopKeyGuard)
  async page(@Bearer() token: string) {
    const checkout = await checkoutByToken(token);
    if (!checkout) return { state: "closed" };
    const { id, brand, customer } = checkout;
    if (await finishedOrder(id)) return { state: "finished" };
    const [catalog, addresses, startCoupon] = await Promise.all([shopCatalog(), customer ? listAddresses(customer.id) : [], couponOf(checkout)]);
    const startIds = resolveItems(checkout.items, catalog.products).map((p) => p.id);
    if (!startIds.length) return { state: "empty", brandId: brand };
    return {
      state: "open", id, brandId: brand, startIds, startBumps: checkout.bumps, startCoupon, demo: !razorpayKeys(),
      customer: customer && { name: customer.name, email: customer.email, phone: customer.phone, addresses }, ...catalog,
    };
  }

  /** What the thank-you page shows. Holds course links only when the order is paid. */
  @Get("api/checkout/finished")
  @UseGuards(ShopKeyGuard)
  async finished(@Bearer() token: string) {
    const checkout = await checkoutByToken(token);
    if (!checkout) return { state: "closed" };
    const order = await finishedOrder(checkout.id);
    if (!order) return { state: "open" };
    return { state: "finished", order, brandId: checkout.brand, hasAccount: !!checkout.customer, emailed: emailReady(checkout.brand) };
  }

  /** Saves the order after something was removed or an offer was ticked on the checkout page. */
  @PostOk("api/checkout/items")
  async items(@Req() request: Request, @FieldsOf() body: Fields) {
    const checkout = await openCheckout(request, body.checkout);
    await keepItems(checkout, text(body, "items").split(","), text(body, "bumps").split(","));
    return { ok: true };
  }

  /** Puts a coupon code on the open checkout, or takes it off when the code is empty. */
  @PostOk("api/checkout/coupon")
  async coupon(@Req() request: Request, @FieldsOf() body: Fields) {
    return { coupon: await applyCoupon(await openCheckout(request, body.checkout), text(body, "code")) };
  }

  @PostOk("api/orders")
  async order(@Req() request: Request, @FieldsOf() body: Fields) {
    const checkout = await openCheckout(request, body.checkout, "You opened another checkout in a different tab. Please continue there, or refresh this page.");
    try {
      return await placeOrder(checkout, body);
    } catch (error) {
      if (error instanceof UserError) throw error;
      console.error(error);
      throw new UserError("We couldn’t open the payment. Nothing was charged. Please try again.", 502);
    }
  }
}
