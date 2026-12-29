import { defaultSettings } from "../db/seed/settings.ts";
import { query } from "../db/client.ts";
import { showsWith } from "../../shared/pricing.ts";
import { POLICIES } from "../../shared/policies.ts";
import { policiesOf } from "./policies.ts";
import type { Bump, Product, Settings, ShopProduct, Testimonial } from "../../shared/types.ts";

const list = (text: string) => text.split(",").filter(Boolean);

type ProductRow = {
  id: string; brand: Product["brand"]; name: string; description: string; format: Product["format"]; price: number;
  regular_price: number | null; image: string; youtube_url: string; instagram_url: string; access_url: string; includes: string; active: boolean; category: Product["category"];
};
const toProduct = (r: ProductRow): Product => ({
  id: r.id, brand: r.brand, name: r.name, description: r.description, format: r.format, price: r.price,
  regularPrice: r.regular_price ?? undefined, image: r.image, youtubeUrl: r.youtube_url, instagramUrl: r.instagram_url,
  accessUrl: r.access_url, includes: list(r.includes), active: r.active, category: r.category,
});

export const allProducts = async () => (await query<ProductRow>("select * from shop.products order by sort")).map(toProduct);
export const productById = async (id: string) => (await query<ProductRow>("select * from shop.products where id = $1", [id])).map(toProduct)[0];

/** The YouTube and Instagram previews shown on the landing pages. */
export const savePreviewLinks = (links: { id: string; youtube: string; instagram: string }[]) =>
  query(
    `update shop.products p set youtube_url = x.youtube, instagram_url = x.instagram
     from json_to_recordset($1::text::json) as x(id text, youtube text, instagram text) where p.id = x.id`,
    [JSON.stringify(links)],
  );

type BumpRow = { id: string; offer: string; price: number; show_with: string; title: string; text: string; active: boolean };
export const allBumps = async (): Promise<Bump[]> =>
  (await query<BumpRow>("select * from shop.bumps order by sort")).map(({ show_with, ...b }) => ({
    id: b.id, offer: b.offer, price: b.price, title: b.title, text: b.text, active: b.active, showWith: list(show_with),
  }));

type TestimonialRow = Omit<Testimonial, "videoUrl"> & { video_url: string };
export const allTestimonials = async (): Promise<Testimonial[]> =>
  (await query<TestimonialRow>("select * from shop.testimonials order by id")).map(({ video_url, ...t }) => ({ ...t, videoUrl: video_url }));

export async function getSettings(): Promise<Settings> {
  const rows = await query<{ key: string; value: string }>("select key, value from shop.settings");
  const saved = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return {
    shippingFee: saved.shipping_fee === undefined ? defaultSettings.shippingFee : Number(saved.shipping_fee),
    rainbowInvitationVideo: saved.rainbow_invitation_video ?? defaultSettings.rainbowInvitationVideo,
  };
}

export const saveSetting = (key: "shipping_fee" | "rainbow_invitation_video", value: string) =>
  query("insert into shop.settings values ($1, $2) on conflict (key) do update set value = excluded.value", [key, value]);

/** Only fields a shopper may see: no delivery links. */
export const forShop = ({ id, brand, name, format, price, regularPrice, image, includes }: Product): ShopProduct => ({
  id, brand, name, format, price, regularPrice, image, includes,
});

export async function shopCatalog() {
  const [products, bumps, settings] = await Promise.all([allProducts(), allBumps(), getSettings()]);
  return { products: products.filter((p) => p.active).map(forShop), bumps: bumps.filter((b) => b.active), shippingFee: settings.shippingFee };
}

/** Everything a landing page shows, with full picture addresses. Public: no delivery links. */
export async function siteCatalog(brand: Product["brand"], origin: string) {
  const full = (path: string) => (path ? origin + path : "");
  const [products, bumps, testimonials, settings, policies] = await Promise.all([allProducts(), allBumps(), allTestimonials(), getSettings(), policiesOf(brand)]);
  const shown = products.filter((p) => p.active);
  const offerPrice = (id: string) => bumps.filter((b) => b.active && b.offer === id).map((b) => b.price).sort((a, b) => a - b)[0] ?? null;
  return {
    products: shown.filter((p) => p.brand === brand).map((p) => ({
      id: p.id, name: p.name, description: p.description, format: p.format, category: p.category, includes: p.includes ?? [], price: p.price,
      regularPrice: p.regularPrice ?? null, offerPrice: offerPrice(p.id), image: full(p.image), youtubeUrl: p.youtubeUrl, instagramUrl: p.instagramUrl,
    })),
    /** Extras for the cart page. `showWith` holds the product IDs of this website that bring each one up. */
    offers: bumps.filter((b) => b.active).flatMap((b) => {
      const p = shown.find((x) => x.id === b.offer);
      const showWith = shown.filter((x) => x.brand === brand && showsWith(b, x.id)).map((x) => x.id);
      return p && showWith.length ? [{ id: b.id, product: p.id, title: b.title, text: b.text, price: b.price, regularPrice: p.regularPrice ?? p.price, format: p.format, image: full(p.image), showWith }] : [];
    }),
    testimonials: testimonials.filter((t) => t.active && t.brand === brand).map(({ id, text, author, context, image, videoUrl }) => ({
      id, text, author, context, image: full(image), videoUrl,
    })),
    policies: policies.filter((p) => p.live).map(({ kind, text, updated }) => ({ kind, title: POLICIES[kind], text, updated })),
    invitationVideo: brand === "rainbow" ? settings.rainbowInvitationVideo : "",
  };
}
