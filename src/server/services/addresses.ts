import { addressNames, checkFields, emptyBuyer, type Buyer } from "../../shared/buyer.ts";
import { ADDRESS_LABELS, type Address } from "../../shared/types.ts";
import { query } from "../db/client.ts";
import { UserError } from "../errors.ts";

/** Delivery addresses kept in customer accounts. Each account always has one default when it has any. */
const MOST = 10;

type Input = Pick<Buyer, "address" | "city" | "state" | "pin"> & { id?: number; label?: string; isDefault?: boolean };

export const listAddresses = (customerId: number) =>
  query<Address>(`select id, label, address, city, state, pin, is_default as "isDefault" from shop.addresses where customer_id = $1 order by is_default desc, id`, [customerId]);

export async function saveAddress(customerId: number, { id, label = "Home", isDefault = false, ...typed }: Input) {
  const { address, city, state, pin } = Object.fromEntries(Object.entries(typed).map(([k, v]) => [k, v.trim()])) as typeof typed;
  const [problem] = Object.values(checkFields({ ...emptyBuyer, address, city, state, pin }, addressNames));
  if (problem) throw new UserError(`${problem}.`);
  const kind = ADDRESS_LABELS.find((l) => l === label) ?? "Other";

  const saved = await listAddresses(customerId);
  if (id && !saved.some((a) => a.id === id)) throw new UserError("That address is no longer in your account.", 404);
  if (!id && saved.length >= MOST) throw new UserError(`You can keep up to ${MOST} addresses. Please remove one first.`);

  const [row] = id
    ? await query<{ id: number }>("update shop.addresses set label = $1, address = $2, city = $3, state = $4, pin = $5 where id = $6 and customer_id = $7 returning id", [kind, address, city, state, pin, id, customerId])
    : await query<{ id: number }>("insert into shop.addresses (label, address, city, state, pin, customer_id) values ($1, $2, $3, $4, $5, $6) returning id", [kind, address, city, state, pin, customerId]);
  if (row && (isDefault || !saved.length)) await makeDefault(customerId, row.id);
}

const makeDefault = (customerId: number, id: number) => query("update shop.addresses set is_default = (id = $2) where customer_id = $1", [customerId, id]);

export async function removeAddress(customerId: number, id: number) {
  await query("delete from shop.addresses where id = $1 and customer_id = $2", [id, customerId]);
  const [first, ...rest] = await listAddresses(customerId);
  if (first && ![first, ...rest].some((a) => a.isDefault)) await makeDefault(customerId, first.id);
}

/** Keeps what a logged-in buyer typed at the checkout, so next time it is filled in. Never stops an order. */
export async function rememberBuyer(customerId: number, buyer: Buyer, keepAddress: boolean) {
  await query("update shop.customers set phone = $1 where id = $2 and phone = ''", [buyer.phone, customerId]);
  if (!keepAddress) return;
  const same = (a: Address) => addressNames.every((f) => a[f as "city"].toLowerCase() === buyer[f].toLowerCase());
  if ((await listAddresses(customerId)).some(same)) return;
  const { address, city, state, pin } = buyer;
  await saveAddress(customerId, { address, city, state, pin }).catch(console.error);
}
