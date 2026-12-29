import { brands, type BrandId } from "../../config/brands.ts";
import { CATEGORIES, FORMATS } from "../../shared/types.ts";
import { newToken } from "../auth/passwords.ts";
import { query } from "../db/client.ts";
import { UserError } from "../errors.ts";
import { allProducts, productById, savePreviewLinks, saveSetting } from "./catalog.ts";
import { saveCoupon } from "./coupons.ts";
import { savePolicy } from "./policies.ts";

/** Checks and saves what was typed into the admin's forms. */

/** What the admin does next: show `ok` in the form, or go to another page. */
export type FormResult = { ok: string } | { go: string };
type Form = URLSearchParams;

/* ---------- reading a form ---------- */

export const text = (f: Form, name: string, max = 5000) => (f.get(name) ?? "").trim().slice(0, max);

function need(f: Form, name: string, label: string, max?: number) {
  const value = text(f, name, max);
  if (!value) throw new UserError(`Please add ${label}.`);
  return value;
}
function rupees(f: Form, name: string, label: string, min = 1) {
  const value = Number(text(f, name).replace(/[₹,\s]/g, ""));
  if (!text(f, name) || !Number.isInteger(value) || value < min || value > 1_000_000) throw new UserError(`${label} must be a whole number of rupees.`);
  return value;
}
function wholeNumber(f: Form, name: string, label: string, max = 1_000_000) {
  const value = Number(text(f, name).replace(/[%,\s]/g, ""));
  if (!text(f, name) || !Number.isInteger(value) || value < 1 || value > max) throw new UserError(`${label} must be a whole number from 1 to ${max.toLocaleString("en-IN")}.`);
  return value;
}
function link(f: Form, name: string, label: string) {
  const value = text(f, name, 1000);
  if (value && !/^https?:\/\/[^\s.]+\.\S+$/i.test(value)) throw new UserError(`${label} must be a full link that starts with https://`);
  return value;
}
function image(f: Form) {
  const value = text(f, "image", 300);
  if (value && !/^\/(media|products|testimonials)\/[\w.-]+$/.test(value)) throw new UserError("Please upload the picture again.");
  return value;
}
function brand(f: Form, name = "brand"): BrandId {
  const value = text(f, name);
  if (!Object.hasOwn(brands, value)) throw new UserError("Please choose a website.");
  return value as BrandId;
}
const prefix = { rainbow: "RH", siddhi: "SB" };
export const saved = (page: string, name: string) => ({ go: `/admin/${page}?saved=${encodeURIComponent(name.slice(0, 80))}` });

/* ---------- products ---------- */

export async function saveProduct(f: Form): Promise<FormResult> {
  const existing = text(f, "id") ? await productById(text(f, "id")) : undefined;
  const site = existing?.brand ?? brand(f);
  const name = need(f, "name", "a product name", 150);
  const format = text(f, "format");
  if (!FORMATS.includes(format as never)) throw new UserError("Please choose a type.");
  const price = rupees(f, "price", "The price");
  const regular = text(f, "regularPrice") ? rupees(f, "regularPrice", "The full price") : null;
  if (regular !== null && regular <= price) throw new UserError("The full price must be higher than the selling price, or empty.");
  const picture = image(f);
  if (!picture) throw new UserError("Please add a picture.");
  const catalog = await allProducts();
  const includes = f.getAll("includes").filter((id) => id !== existing?.id && catalog.some((p) => p.id === id));
  const category = site === "siddhi" ? text(f, "category") : "";
  if (site === "siddhi" && !Object.hasOwn(CATEGORIES, category)) throw new UserError("Please choose which Siddhi Buddhi page shows it.");
  const values = [name, text(f, "description"), format, price, regular, picture, link(f, "youtubeUrl", "The YouTube link"),
    link(f, "instagramUrl", "The Instagram link"), link(f, "accessUrl", "The course or file link"), includes.join(","), f.has("active"), category];

  if (existing) {
    await query(
      `update shop.products set name=$1, description=$2, format=$3, price=$4, regular_price=$5, image=$6, youtube_url=$7,
       instagram_url=$8, access_url=$9, includes=$10, active=$11, category=$12 where id=$13`, [...values, existing.id]);
  } else {
    const slug = name.toUpperCase().normalize("NFD").replace(/[^A-Z0-9]+/g, "-").slice(0, 28).replace(/^-|-$/g, "") || "ITEM";
    let id = `${prefix[site]}-${slug}`;
    for (let n = 2; catalog.some((p) => p.id === id); n++) id = `${prefix[site]}-${slug}-${n}`;
    await query(
      `insert into shop.products (name, description, format, price, regular_price, image, youtube_url, instagram_url, access_url, includes, active, category, id, brand)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`, [...values, id, site]);
  }
  return saved("products", name);
}

/** The YouTube and Instagram links of one website, all at once. */
export async function savePreviews(f: Form): Promise<FormResult> {
  const site = brand(f, "site");
  const products = (await allProducts()).filter((p) => p.brand === site && f.has(`youtube:${p.id}`));
  const links = products.map((p) => ({
    id: p.id,
    youtube: link(f, `youtube:${p.id}`, `The YouTube link for “${p.name}”`),
    instagram: link(f, `instagram:${p.id}`, `The Instagram link for “${p.name}”`),
  }));
  const invitation = link(f, "invitation", "The invitation video link");
  await savePreviewLinks(links);
  if (site === "rainbow") await saveSetting("rainbow_invitation_video", invitation);
  return { ok: "Links saved. The website shows them in about 15 seconds." };
}

/* ---------- offers and coupons ---------- */

export async function saveBump(f: Form): Promise<FormResult> {
  const offer = await productById(text(f, "offer"));
  if (!offer) throw new UserError("Please choose the product to offer.");
  const price = rupees(f, "price", "The offer price");
  if (price > offer.price) throw new UserError(`The offer price can’t be higher than the normal price (₹${offer.price}).`);
  const title = need(f, "title", "a headline", 150);
  const known = new Set(["RH-*", "SB-*", ...(await allProducts()).map((p) => p.id)]);
  const showWith = f.getAll("showWith").filter((x) => known.has(x));
  if (!showWith.length) throw new UserError("Please choose at least one product to show this offer with.");
  const values = [offer.id, price, showWith.join(","), title, text(f, "text", 500), f.has("active")];
  const id = text(f, "id");
  if (id) await query("update shop.bumps set offer=$1, price=$2, show_with=$3, title=$4, text=$5, active=$6 where id=$7", [...values, id]);
  else await query("insert into shop.bumps (offer, price, show_with, title, text, active, id) values ($1,$2,$3,$4,$5,$6,$7)", [...values, `BUMP-${newToken().slice(0, 10)}`]);
  return saved("bumps", title);
}

export async function deleteBump(f: Form): Promise<FormResult> {
  await query("delete from shop.bumps where id = $1", [text(f, "id")]);
  return { go: "/admin/bumps" };
}

export async function saveCouponForm(f: Form): Promise<FormResult> {
  const made = text(f, "made");
  const kind = text(f, "kind") === "rupees" ? "rupees" : "percent";
  const code = await saveCoupon({
    code: made || need(f, "code", "the code"),
    brand: text(f, "brand") ? brand(f) : "",
    kind,
    amount: kind === "percent" ? wholeNumber(f, "amount", "The percentage", 90) : rupees(f, "amount", "The discount"),
    minOrder: text(f, "minOrder") ? rupees(f, "minOrder", "The smallest order", 0) : 0,
    endsOn: text(f, "endsOn"),
    maxUses: text(f, "maxUses") ? wholeNumber(f, "maxUses", "The number of orders") : null,
    active: f.has("active"),
  }, !made);
  return saved("coupons", code);
}

/* ---------- words and settings ---------- */

export async function saveTestimonial(f: Form): Promise<FormResult> {
  const words = text(f, "text"), picture = image(f), video = link(f, "videoUrl", "The video link");
  if (!words && !picture && !video) throw new UserError("Please add a description, a picture or a video link.");
  const values = [brand(f), words, text(f, "author", 150), text(f, "context", 150), picture, video, f.has("active")];
  const id = Number(f.get("id"));
  if (id) await query("update shop.testimonials set brand=$1, text=$2, author=$3, context=$4, image=$5, video_url=$6, active=$7 where id=$8", [...values, id]);
  else await query("insert into shop.testimonials (brand, text, author, context, image, video_url, active) values ($1,$2,$3,$4,$5,$6,$7)", values);
  return saved("testimonials", "Testimonial");
}

export async function deleteTestimonial(f: Form): Promise<FormResult> {
  await query("delete from shop.testimonials where id = $1", [Number(f.get("id"))]);
  return { go: "/admin/testimonials" };
}

export async function savePolicyPage(f: Form): Promise<FormResult> {
  const live = f.has("live");
  await savePolicy(brand(f, "site"), text(f, "kind"), text(f, "text", 30_000).replace(/\r\n/g, "\n"), live);
  return { ok: live ? "Saved. The website shows it in about 15 seconds." : "Saved as a draft. Visitors can’t see it." };
}

export async function saveShipping(f: Form): Promise<FormResult> {
  await saveSetting("shipping_fee", String(rupees(f, "shippingFee", "The shipping price", 0)));
  return { ok: "Shipping price saved." };
}
