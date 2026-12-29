/** What a buyer types at the checkout. The same rules run in the browser and on the server. */
export type BuyerField = "name" | "email" | "email2" | "phone" | "address" | "city" | "state" | "pin";
export type Buyer = Record<BuyerField, string>;
export type Problems = Partial<Buyer>;

export const contactNames: BuyerField[] = ["name", "email", "email2", "phone"];
export const addressNames: BuyerField[] = ["address", "city", "state", "pin"];

export const emptyBuyer: Buyer = { name: "", email: "", email2: "", phone: "", address: "", city: "", state: "", pin: "" };

const LIMITS: Record<BuyerField, number> = { name: 100, email: 150, email2: 150, phone: 25, address: 250, city: 80, state: 80, pin: 6 };

const isPhone = (value: string) => {
  const digits = value.replace(/\D/g, "").length;
  return digits >= 7 && digits <= 15;
};

const RULES: Record<BuyerField, { ok: (value: string, buyer: Buyer) => boolean; problem: string }> = {
  name: { ok: Boolean, problem: "Please add your full name" },
  email: { ok: (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), problem: "Please add a valid email address" },
  email2: { ok: (v, b) => !!v && v.toLowerCase() === b.email.trim().toLowerCase(), problem: "Please type the same email address in both boxes" },
  phone: { ok: isPhone, problem: "Please add your phone number with country code" },
  address: { ok: Boolean, problem: "Please add your street address" },
  city: { ok: Boolean, problem: "Please add your city" },
  state: { ok: Boolean, problem: "Please add your state" },
  pin: { ok: (v) => /^[1-9]\d{5}$/.test(v), problem: "Please add a 6-digit Indian PIN code" },
};

/** Returns a message for each of these fields that needs fixing. */
export function checkFields(buyer: Buyer, fields: BuyerField[]): Problems {
  const problems: Problems = {};
  for (const field of fields) {
    const value = buyer[field].trim();
    if (!RULES[field].ok(value, buyer)) problems[field] = RULES[field].problem;
    else if (value.length > LIMITS[field]) problems[field] = `Please use ${LIMITS[field]} characters or fewer`;
  }
  return problems;
}

export const checkBuyer = (buyer: Buyer, needsShipping: boolean) => checkFields(buyer, needsShipping ? [...contactNames, ...addressNames] : contactNames);

/** Accepts only the known fields, as text, from untrusted input. */
export function readBuyer(input: unknown): Buyer {
  const source = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const buyer = { ...emptyBuyer };
  for (const f of Object.keys(emptyBuyer) as BuyerField[]) if (typeof source[f] === "string") buyer[f] = source[f].trim();
  return buyer;
}
