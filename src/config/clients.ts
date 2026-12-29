import { brands, type BrandId } from "./brands.ts";

/** Addresses and the websites that may use the central login. */
const address = (set: string | undefined, local: string) => (set || (process.env.NODE_ENV === "development" ? local : "")).replace(/\/$/, "");

/** Where browsers reach this API. The login page lives here. */
export const apiUrl = () => address(process.env.API_URL, "http://localhost:3003");
/** The checkout website, which also holds the product pictures. */
export const checkoutUrl = () => address(process.env.CHECKOUT_URL, "http://localhost:3001");

/** `brand` picks the look of the login page and who its emails come from. */
export type Client = { name: string; url: string; brand: BrandId };

/** A website is listed here before its visitors can log in. Login codes are only ever sent to `<url>/auth/callback`. */
export function clients(): Record<string, Client> {
  const courses = address(process.env.COURSES_URL, "http://localhost:3004");
  return {
    rainbow: { name: brands.rainbow.short, url: brands.rainbow.url, brand: "rainbow" },
    siddhi: { name: brands.siddhi.short, url: brands.siddhi.url, brand: "siddhi" },
    ...(courses && { courses: { name: "Courses", url: courses, brand: "rainbow" as const } }),
  };
}

export const callbackOf = (client: Client) => `${client.url}/auth/callback`;
