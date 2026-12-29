import { CHECKOUT_COOKIE } from "../config/cookies.ts";
import { UserError } from "../server/errors.ts";
import { checkoutByToken } from "../server/services/checkouts.ts";
import { cookie, type Request } from "./request.ts";

/** The checkout this browser was let into. `id` is the one its page shows, which may be an older tab. */
export async function openCheckout(request: Request, id: unknown, otherTab = "Another checkout is open. Please refresh this page.") {
  const checkout = await checkoutByToken(cookie(request, CHECKOUT_COOKIE));
  if (!checkout) throw new UserError("This checkout has closed. Please open it again from your cart.", 403);
  if (id !== checkout.id) throw new UserError(otherTab, 409);
  return checkout;
}
