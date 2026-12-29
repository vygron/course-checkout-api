import type { Coupon } from "../../shared/pricing.ts";
import { checkNotLocked, recordFailure } from "../auth/throttle.ts";
import { query } from "../db/client.ts";
import { UserError } from "../errors.ts";
import type { Checkout } from "./checkouts.ts";
import { razorpayKeys } from "./razorpay.ts";
import { indianDay } from "./reports.ts";

/** Coupon codes. What a code takes off is worked out by `couponDiscount` in shared/pricing.ts. */
export type SavedCoupon = Coupon & {
  /** The last day it works, in Indian time, like "2027-01-31". Empty means no end. */
  endsOn: string;
  /** Null means no limit. */
  maxUses: number | null;
  active: boolean;
};

const columns = `c.code, c.brand, c.kind, c.amount, c.min_order as "minOrder", c.ends_on as "endsOn", c.max_uses as "maxUses", c.active`;
// A deleted code can be made again: only orders since then count
const itsOrders = "o.coupon = c.code and o.created_at >= c.created_at";
/** Demo orders use up a code only while the whole shop is a demo. */
const finished = () => (razorpayKeys() ? "paid" : "demo");

export const cleanCode = (code: string) => code.trim().toUpperCase();

/**
 * The code, if it can be used in this checkout now. Someone who is paying holds a use for 30 minutes, so a
 * limited code isn't promised to two buyers. A payment finished later than that is still accepted.
 */
export async function findCoupon(code: string, checkoutId: number): Promise<Coupon> {
  const [found] = await query<SavedCoupon & { used: number }>(
    `select ${columns},
       (select count(distinct coalesce(o.checkout_id::text, o.id::text)) from shop.orders o where ${itsOrders} and (o.status = $2
         or (o.status = 'pending' and o.created_at > now() - interval '30 minutes' and o.checkout_id is distinct from $3)))::int as used
     from shop.coupons c where c.code = $1 and c.active`,
    [cleanCode(code), finished(), checkoutId],
  );
  if (!found) throw new UserError("That code isn’t valid. Please check the spelling.");
  const { endsOn, maxUses, used, brand, kind, amount, minOrder } = found;
  if (endsOn && endsOn < indianDay()) throw new UserError(`The code ${found.code} has ended.`);
  if (maxUses !== null && used >= maxUses) throw new UserError(`The code ${found.code} has been fully used.`);
  return { code: found.code, brand, kind, amount, minOrder };
}

const keepCoupon = (checkoutId: number, code: string) => query("update shop.checkouts set coupon = $1 where id = $2", [code, checkoutId]);

/** Puts a code on a checkout. An empty code takes it off. */
export async function applyCoupon(checkout: Checkout, typed: string) {
  const code = cleanCode(typed).slice(0, 40);
  if (!code) {
    await keepCoupon(checkout.id, "");
    return null;
  }
  const login = `coupon:${checkout.id}`;
  await checkNotLocked(login); // so codes can't be guessed
  try {
    const coupon = await findCoupon(code, checkout.id);
    await keepCoupon(checkout.id, coupon.code);
    return coupon;
  } catch (error) {
    if (error instanceof UserError) await recordFailure(login);
    throw error;
  }
}

/** The code saved on a checkout, or null when it has stopped working since. */
export async function couponOf(checkout: Checkout) {
  if (!checkout.coupon) return null;
  try {
    return await findCoupon(checkout.coupon, checkout.id);
  } catch (error) {
    if (!(error instanceof UserError)) throw error;
    await keepCoupon(checkout.id, "");
    return null;
  }
}

/* ---------- for the admin ---------- */

export type CouponReport = SavedCoupon & { used: number; given: number; ended: boolean };

export async function allCoupons(): Promise<CouponReport[]> {
  const rows = await query<Omit<CouponReport, "ended">>(
    `select ${columns}, count(o.id)::int as used, coalesce(sum(o.discount), 0)::int as given
     from shop.coupons c left join shop.orders o on ${itsOrders} and o.status = $1
     group by c.code order by c.created_at desc`, [finished()]);
  const today = indianDay();
  return rows.map((c) => ({ ...c, ended: !!c.endsOn && c.endsOn < today }));
}

const isDay = (s: string) => /^20\d\d-\d\d-\d\d$/.test(s) && new Date(`${s}T00:00:00Z`).toJSON()?.slice(0, 10) === s;

/** The code itself never changes once made, so its orders can always be found. */
export async function saveCoupon(c: SavedCoupon, isNew: boolean) {
  const code = cleanCode(c.code);
  if (isNew && !/^[A-Z0-9-]{3,20}$/.test(code)) throw new UserError("The code needs 3 to 20 letters or numbers, without spaces. For example: DIWALI20.");
  if (c.kind === "percent" && (c.amount < 1 || c.amount > 90)) throw new UserError("The discount must be from 1 to 90 percent.");
  if (c.endsOn && !isDay(c.endsOn)) throw new UserError("Please choose the last day again.");
  const values = [code, c.brand, c.kind, c.amount, c.minOrder, c.endsOn, c.maxUses, c.active];
  const [done] = await query(
    isNew
      ? "insert into shop.coupons (code, brand, kind, amount, min_order, ends_on, max_uses, active) values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict do nothing returning code"
      : "update shop.coupons set brand=$2, kind=$3, amount=$4, min_order=$5, ends_on=$6, max_uses=$7, active=$8 where code=$1 returning code",
    values,
  );
  if (!done) throw new UserError(isNew ? `The code ${code} already exists.` : "That coupon no longer exists.");
  return code;
}

export const deleteCoupon = (code: string) => query("delete from shop.coupons where code = $1", [code]);
