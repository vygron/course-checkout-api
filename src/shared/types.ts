import type { BrandId } from "../config/brands.ts";

export const FORMATS = ["Digital journey", "Digital kit", "EBook", "Online course", "Printed book"] as const;
export type Format = (typeof FORMATS)[number];

/** What a shopper may see. */
export type ShopProduct = {
  id: string;
  brand: BrandId;
  name: string;
  format: Format;
  price: number;
  /** Higher "was" price, shown struck through. */
  regularPrice?: number;
  image: string;
  /** Products already inside this one. They are dropped from a cart that holds both. */
  includes?: string[];
};

/** Pages of the Siddhi Buddhi site. Rainbow Holystic has one page, so its products have no category. */
export const CATEGORIES = { language: "Language", spiritual: "Spiritual", wellbeing: "Wellbeing" } as const;
export type Category = keyof typeof CATEGORIES | "";

export type Product = ShopProduct & {
  category: Category;
  description: string;
  youtubeUrl: string;
  instagramUrl: string;
  /** Where a buyer goes after paying. Never send this to someone who hasn't paid. */
  accessUrl: string;
  active: boolean;
};

export type Bump = {
  id: string;
  /** Product added to the order when ticked. */
  offer: string;
  price: number;
  /** Shown when the cart holds one of these IDs, or any ID with this prefix ("SB-*"). */
  showWith: string[];
  title: string;
  text: string;
  active?: boolean;
};

export type Testimonial = {
  id: number;
  brand: BrandId;
  text: string;
  author: string;
  context: string;
  image: string;
  videoUrl: string;
  active: boolean;
};

export const ADDRESS_LABELS = ["Home", "Work", "Other"] as const;

/** A delivery address kept in a customer's account. */
export type Address = { id: number; label: string; address: string; city: string; state: string; pin: string; isDefault: boolean };

export type Settings = { shippingFee: number; rainbowInvitationVideo: string };
