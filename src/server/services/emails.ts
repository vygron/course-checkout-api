import { brands, type BrandId } from "../../config/brands.ts";
import { apiUrl } from "../../config/clients.ts";
import { inr } from "../../shared/pricing.ts";
import { query } from "../db/client.ts";
import { accessLinks } from "./orders.ts";

/**
 * Emails to customers, sent through Resend (resend.com). Each website has its own sender address.
 * Without the settings in .env.example nothing is sent and the shop works as before.
 */
const senders: Record<BrandId, () => string | undefined> = {
  rainbow: () => process.env.EMAIL_FROM_RAINBOW,
  siddhi: () => process.env.EMAIL_FROM_SIDDHI,
};
const colours: Record<BrandId, string> = { rainbow: "#c22a68", siddhi: "#be007c" };

export const emailReady = (brand: BrandId) => !!process.env.RESEND_API_KEY && !!senders[brand]();

/** Both websites can send. */
export const emailsReady = () => (Object.keys(brands) as BrandId[]).every(emailReady);

type Block = { text: string } | { button: string; href: string } | { rows: [string, string][] };
type Email = { brand: BrandId; to: string; subject: string; blocks: Block[] };

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function toHtml({ brand, subject, blocks }: Email) {
  const { name, url, support } = brands[brand];
  const colour = colours[brand];
  const html = blocks.map((b) => {
    if ("text" in b) return `<p style="margin:0 0 16px">${escape(b.text)}</p>`;
    if ("button" in b) return `<p style="margin:0 0 16px"><a href="${escape(b.href)}" style="display:inline-block;padding:13px 24px;border-radius:8px;background:${colour};color:#ffffff;font-weight:bold;text-decoration:none">${escape(b.button)}</a></p>`;
    return `<table role="presentation" width="100%" style="margin:0 0 16px;border-collapse:collapse">${b.rows.map(([left, right]) => `<tr><td style="padding:9px 12px 9px 0;border-bottom:1px solid #e3e3e3">${escape(left)}</td><td align="right" style="padding:9px 0;border-bottom:1px solid #e3e3e3;white-space:nowrap">${escape(right)}</td></tr>`).join("")}</table>`;
  }).join("");
  return `<!doctype html><html lang="en"><body style="margin:0;padding:24px 12px;background:#f4f4f4;font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#222222"><div style="max-width:560px;margin:0 auto;padding:28px 24px;border-radius:12px;background:#ffffff"><p style="margin:0 0 20px;font-size:18px;font-weight:bold;color:${colour}">${escape(name)}</p><h1 style="margin:0 0 16px;font-size:24px;line-height:1.25">${escape(subject)}</h1>${html}<p style="margin:24px 0 0;font-size:14px;color:#555555">Need help? <a href="${escape(support.href)}" style="color:${colour}">${escape(support.label)}</a> · <a href="${escape(url)}" style="color:${colour}">Visit our website</a></p></div></body></html>`;
}

const toText = ({ brand, blocks }: Email) =>
  [...blocks.map((b) => ("text" in b ? b.text : "button" in b ? `${b.button}: ${b.href}` : b.rows.map((r) => r.join(": ")).join("\n"))), `${brands[brand].name}\n${brands[brand].support.href}`].join("\n\n");

async function send(email: Email) {
  const { brand, to, subject } = email;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: `${brands[brand].name} <${senders[brand]()}>`, to: [to], subject, html: toHtml(email), text: toText(email) }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`The email service answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

/* ---------- orders ---------- */

type OrderRow = { id: string; brand: BrandId; number: number; name: string; email: string; total: number; shipping: number; coupon: string; discount: number; address: string; tracking: string; customer_id: number | null; items: { name: string; price: number }[] };

const readOrder = async (id: string) =>
  (await query<OrderRow>(
    `select o.id, coalesce(nullif(o.brand, ''), (select i.brand from shop.order_items i where i.order_id = o.id limit 1)) as brand, o.number, o.name, o.email, o.total, o.shipping, o.coupon, o.discount,
       o.address, o.tracking, o.customer_id, (select json_agg(json_build_object('name', i.name, 'price', i.price)) from shop.order_items i where i.order_id = o.id) as items
     from shop.orders o where o.id::text = $1 and o.status = 'paid'`, [id]))[0];

/**
 * "Thank you for your order", with the course links. The browser and Razorpay may both report a payment, so
 * the order is claimed first and the email goes out once. `again` is for the button in the admin.
 */
export async function sendOrderEmail(orderId: string, again = false) {
  const order = await readOrder(orderId);
  if (!order || !emailReady(order.brand)) return false;
  const [claimed] = await query("update shop.orders set emailed_at = now() where id = $1 and (emailed_at is null or $2) returning id", [order.id, again]);
  if (!claimed) return false;
  try {
    const links = await accessLinks(order.id);
    await send({
      brand: order.brand, to: order.email, subject: `Thank you for your order #${order.number}`,
      blocks: [
        { text: `Namaste ${order.name}, we have received your payment.` },
        ...links.map((l) => ({ button: `Open ${l.name}`, href: l.url })),
        { rows: [...order.items.map((i): [string, string] => [i.name, inr(i.price)]), ...(order.discount ? [[`Coupon ${order.coupon}`, `−${inr(order.discount)}`] as [string, string]] : []), ...(order.shipping ? [["Shipping", inr(order.shipping)] as [string, string]] : []), ["Total paid", inr(order.total)]] },
        ...(order.address ? [{ text: `We will post your printed book to: ${order.address}` }] : []),
        ...(!links.length && !order.address ? [{ text: "We will send you the link to open your order soon." }] : []),
        ...(order.customer_id ? [{ text: `You can always find this order in your account: ${brands[order.brand].url}/account/orders` }] : []),
      ],
    });
    return true;
  } catch (error) {
    await query("update shop.orders set emailed_at = null where id = $1", [order.id]); // shown to the owner as not sent
    throw error;
  }
}

export async function sendPostedEmail(orderId: string) {
  const order = await readOrder(orderId);
  if (!order || !emailReady(order.brand)) return false;
  await send({
    brand: order.brand, to: order.email, subject: `Your order #${order.number} is on its way`,
    blocks: [
      { text: `Namaste ${order.name}, we have posted your order.` },
      ...(order.tracking ? [{ rows: [["Tracking", order.tracking] as [string, string]] }] : []),
      { text: `It is going to: ${order.address}` },
    ],
  });
  return true;
}

/* ---------- passwords ---------- */

export const sendResetEmail = ({ brand, name, email, token }: { brand: BrandId; name: string; email: string; token: string }) =>
  send({
    brand, to: email, subject: "Choose a new password",
    blocks: [
      { text: `Namaste ${name}, press the button to choose a new password. It works once, for one hour.` },
      { button: "Choose a new password", href: `${apiUrl()}/sso/reset?brand=${brand}&token=${token}` },
      { text: "If you didn’t ask for this, you can ignore this email. Your password stays the same." },
    ],
  });
