import { Controller, Req } from "@nestjs/common";
import { later } from "../http/later.ts";
import { FieldsOf, PostOk, text, type Fields, type Request } from "../http/request.ts";
import { UserError } from "../server/errors.ts";
import { sendOrderEmail } from "../server/services/emails.ts";
import { markPaid } from "../server/services/orders.ts";
import { isRealPayment, isRealWebhook, razorpayKeys } from "../server/services/razorpay.ts";

/** Both may report the same payment. The order is marked once and the email goes out once. */
async function paid(razorpayOrderId: string, paymentId: string) {
  const order = await markPaid(razorpayOrderId, paymentId);
  if (order) later(sendOrderEmail(order)); // the buyer doesn't wait for the email
  return !!order;
}

@Controller("api/payments")
export class PaymentsController {
  /** The checkout page asks this after paying. */
  @PostOk("verify")
  async verify(@FieldsOf() body: Fields) {
    const keys = razorpayKeys();
    const order = text(body, "razorpay_order_id"), payment = text(body, "razorpay_payment_id"), signature = text(body, "razorpay_signature");
    if (!keys || !order || !payment || !isRealPayment(order, payment, signature, keys.secret)) throw new UserError("That payment could not be checked.");
    return { ok: await paid(order, payment) };
  }

  /** Razorpay calls this after a payment, so an order is marked paid even if the buyer closed the page. */
  @PostOk("webhook")
  async webhook(@Req() request: Request, @FieldsOf() body: Fields) {
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET, signature = request.headers["x-razorpay-signature"];
    // The signature covers the exact bytes that were sent
    if (!secret || !request.rawBody || typeof signature !== "string" || !isRealWebhook(request.rawBody.toString("utf8"), signature, secret)) throw new UserError("Not allowed.");
    if (body.event === "order.paid") {
      const { order, payment } = body.payload as { order: { entity: { id: string } }; payment: { entity: { id: string } } };
      await paid(order.entity.id, payment.entity.id);
    }
    return { ok: true };
  }
}
