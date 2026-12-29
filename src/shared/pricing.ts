import type { Bump, Product, ShopProduct } from "./types.ts";

/** Pricing rules. Used by the page to show totals and by the server to charge them. */

export const MAX_BUMPS = 2;

export const isPrinted = (p: ShopProduct) => p.format === "Printed book";

/** Digital products need a course or file link, or buyers get nothing after paying. */
export const needsLink = (p: Product) => !p.accessUrl && p.format !== "Printed book" && !p.includes?.length;

/** Turns product IDs into products: unknown, repeated and already-included IDs go. */
export function resolveItems<P extends ShopProduct>(ids: string[], products: P[]): P[] {
  const found = [...new Set(ids.map((id) => id.trim().toUpperCase()))]
    .map((id) => products.find((p) => p.id === id))
    .filter((p): p is P => !!p);
  const included = new Set(found.flatMap((p) => p.includes ?? []));
  return found.filter((p) => !included.has(p.id));
}

const matches = (rule: string, id: string) => (rule.endsWith("*") ? id.startsWith(rule.slice(0, -1)) : rule === id);

export const showsWith = (bump: Bump, id: string) => bump.showWith.some((rule) => matches(rule, id));

export type Offer = { bump: Bump; product: ShopProduct };

/** The first MAX_BUMPS bumps that fit the cart and that the buyer doesn't already have. */
export function offersFor(items: ShopProduct[], bumps: Bump[], products: ShopProduct[]): Offer[] {
  const owned = new Set(items.flatMap((p) => [p.id, ...(p.includes ?? [])]));
  return bumps
    .filter((b) => !owned.has(b.offer) && items.some((p) => showsWith(b, p.id)))
    .map((bump) => ({ bump, product: products.find((p) => p.id === bump.offer) }))
    .filter((o): o is Offer => !!o.product)
    .slice(0, MAX_BUMPS);
}

export type OrderLine = {
  id: string; name: string; brand: ShopProduct["brand"]; price: number; isBump: boolean;
  /** This line's share of the coupon, so each website's sales stay right. */
  discount?: number;
};

export type Coupon = {
  code: string;
  /** Empty means products of both websites. */
  brand: ShopProduct["brand"] | "";
  kind: "percent" | "rupees";
  amount: number;
  minOrder: number;
};

const sum = (numbers: number[]) => numbers.reduce((a, b) => a + b, 0);

/** Takes the coupon off the lines it fits. Shipping is never discounted, and at least ₹1 is left to pay. */
export function couponDiscount(lines: OrderLine[], coupon: Coupon | null): { lines: OrderLine[]; discount: number; couponNeeds: string } {
  if (!coupon) return { lines, discount: 0, couponNeeds: "" };
  const { brand, kind, amount, minOrder } = coupon;
  const fits = (l: OrderLine) => !brand || l.brand === brand;
  const cost = sum(lines.filter(fits).map((l) => l.price));
  const products = brand ? `${brand === "rainbow" ? "Rainbow Holystic" : "Siddhi Buddhi"} products` : "products";
  if (!cost) return { lines, discount: 0, couponNeeds: `This code is only for ${products}.` };
  if (cost < minOrder) return { lines, discount: 0, couponNeeds: `This code works when you buy ${products} for ${inr(minOrder)} or more.` };
  const discount = Math.min(kind === "percent" ? Math.round((cost * amount) / 100) : amount, cost - 1);
  // Shared out by price. Rounding the running total makes the parts add up exactly.
  let passed = 0;
  const share = (upTo: number) => Math.round((discount * upTo) / cost);
  const shared = lines.map((l) => {
    if (!fits(l)) return l;
    const before = share(passed);
    passed += l.price;
    return { ...l, discount: share(passed) - before };
  });
  return { lines: shared, discount, couponNeeds: "" };
}

export function priceOrder(items: ShopProduct[], offers: Offer[], tickedBumps: string[], shippingFee: number, coupon: Coupon | null = null) {
  const chosen = offers.filter((o) => tickedBumps.includes(o.bump.id));
  const chosenLines: OrderLine[] = [
    ...items.map(({ id, name, brand, price }) => ({ id, name, brand, price, isBump: false })),
    ...chosen.map(({ bump, product: { id, name, brand } }) => ({ id, name, brand, price: bump.price, isBump: true })),
  ];
  const printed = [...items, ...chosen.map((o) => o.product)].filter(isPrinted);
  const shipping = printed.length ? shippingFee : 0;
  const { lines, discount, couponNeeds } = couponDiscount(chosenLines, coupon);
  return {
    lines, printed, needsShipping: printed.length > 0, shipping, discount, couponNeeds,
    /** The code, once it takes something off. */
    coupon: discount && coupon ? coupon.code : "",
    total: sum(lines.map((l) => l.price)) - discount + shipping,
  };
}

/** What these lines cost before discounts and offers. */
export const fullPrice = (lines: OrderLine[], products: ShopProduct[]) =>
  sum(lines.map((l) => {
    const p = products.find((x) => x.id === l.id);
    return Math.max(l.price, p?.regularPrice ?? p?.price ?? 0);
  }));

export type PricedOrder = ReturnType<typeof priceOrder>;

export const inr = (n: number) => "₹" + n.toLocaleString("en-IN");
