export type BrandId = "rainbow" | "siddhi";

export type Brand = { name: string; short: string; logo: string; url: string; support: { label: string; href: string } };

/** On your own computer the three projects use ports 3000 to 3002. */
const siteUrl = (set: string | undefined, live: string, port: number) =>
  (set || (process.env.NODE_ENV === "development" ? `http://localhost:${port}` : live)).replace(/\/$/, "");

export const brands: Record<BrandId, Brand> = {
  rainbow: {
    name: "Rainbow Holystic Foundation",
    short: "Rainbow Holystic",
    logo: "/logos/rainbow-holystic.webp",
    url: siteUrl(process.env.RAINBOW_URL, "https://rainbow-holystic.vercel.app", 3000),
    support: { label: "Message us on Instagram", href: "https://www.instagram.com/rainbowholysticfoundation" },
  },
  siddhi: {
    name: "Siddhi Buddhi",
    short: "Siddhi Buddhi",
    logo: "/logos/siddhi-buddhi.webp",
    url: siteUrl(process.env.SIDDHI_URL, "https://siddhi-buddhi.vercel.app", 3002),
    support: { label: "Message us on WhatsApp", href: "https://wa.me/64211586238" },
  },
};
