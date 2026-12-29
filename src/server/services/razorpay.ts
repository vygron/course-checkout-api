import { createHmac, timingSafeEqual } from "node:crypto";

/** Server only. Without both keys the checkout runs in demo mode and takes no payment. */
export function razorpayKeys() {
  const { RAZORPAY_KEY_ID: id, RAZORPAY_KEY_SECRET: secret } = process.env;
  return id && secret ? { id, secret } : null;
}

export async function createRazorpayOrder(
  keys: { id: string; secret: string },
  order: { rupees: number; notes: Record<string, string> },
): Promise<{ id: string; amount: number }> {
  const res = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Basic " + Buffer.from(`${keys.id}:${keys.secret}`).toString("base64"),
    },
    body: JSON.stringify({ amount: order.rupees * 100, currency: "INR", notes: order.notes }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Razorpay refused the order (${res.status})`);
  return res.json();
}

function signedBy(secret: string, text: string, signature: string) {
  const expected = createHmac("sha256", secret).update(text).digest();
  const given = Buffer.from(signature, "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Proves a success message really came from Razorpay. */
export const isRealPayment = (orderId: string, paymentId: string, signature: string, secret: string) =>
  signedBy(secret, `${orderId}|${paymentId}`, signature);

export const isRealWebhook = (body: string, signature: string, secret: string) => signedBy(secret, body, signature);

/** Razorpay allows 15 notes of 256 characters, so long ID lists are split. */
export function orderNotes(ids: string[], buyer: Record<string, string>) {
  const notes: Record<string, string> = {};
  let part = 1;
  for (const id of ids) {
    const key = `items_${part}`;
    const next = notes[key] ? `${notes[key]},${id}` : id;
    if (next.length > 256) notes[`items_${++part}`] = id;
    else notes[key] = next;
  }
  for (const [k, v] of Object.entries(buyer)) if (v) notes[k] = v.slice(0, 256);
  return notes;
}
