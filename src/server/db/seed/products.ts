import type { ShopProduct as Product } from "../../../shared/types.ts";

/**
 * STARTING product list, used once to fill an empty database.
 * After that, products are edited at /admin, not here.
 */
const book = (
  id: string, name: string, price: number, image: string, format: "EBook" | "Printed book" = "EBook",
): Product => ({ id, brand: "siddhi", name, format, price, image: `/products/${image}.webp` });

const kit = (language: string, price: number): Product => ({
  id: `SB-${language.toUpperCase()}-L1`,
  brand: "siddhi",
  name: `${language} Level 1 Language Kit`,
  format: "Digital kit",
  price,
  image: `/products/${language.toLowerCase()}-kit.webp`,
});

export const products: Product[] = [
  // Rainbow Holystic
  { id: "RH-QUEST", brand: "rainbow", name: "The Rainbow Lotus Quest", format: "Digital journey", price: 2999, regularPrice: 4999, image: "/products/rainbow-lotus-quest.webp" },
  { id: "RH-SISTERS", brand: "rainbow", name: "Divine Sisters Life Vision Journey", format: "Digital journey", price: 2999, regularPrice: 4999, image: "/products/divine-sisters.webp" },
  { id: "RH-BUNDLE", brand: "rainbow", name: "The Family Bundle (both journeys)", format: "Digital journey", price: 4999, regularPrice: 5998, image: "/products/family-bundle.webp", includes: ["RH-QUEST", "RH-SISTERS"] },
  { id: "RH-AYURVEDA", brand: "rainbow", name: "Ayurveda Ebook & Activity Book", format: "EBook", price: 333, image: "/products/learn-and-play-ayurveda.webp" },
  { id: "RH-PLATE", brand: "rainbow", name: "The Rainbow Plate Course", format: "Online course", price: 3999, image: "/products/rainbow-plate.webp" },

  // Siddhi Buddhi: language kits
  kit("Tamil", 5988),
  kit("Telugu", 3999),
  kit("Malayalam", 4999),

  // Siddhi Buddhi: spiritual books
  book("SB-GITA-12", "Bhagavad Gita Wisdom: Chapter 12 Bhakti Yoga", 499, "bhagavad-gita-chapter-12"),
  book("SB-GITA-1-2", "Bhagavad Gita Wisdom: Chapter 1 and 2 Children Stories", 333, "bhagavad-gita-chapters-1-and-2"),
  book("SB-KANDA-SASHTI", "Discover the Magic of Kanda Sashti!", 499, "kanda-sashti-kavasam"),
  book("SB-SHIVA", "Shiva Thandavam: The Divine Rhythm of Shiva", 333, "shiva-thandavam"),
  book("SB-LINGASHTAKAM", "Lingashtakam: A Journey of Devotion & Divine Energy", 333, "lingashtakam"),
  book("SB-MAHISHASURA", "Mahishasura Mardini: The Power of the Divine Mother", 399, "mahishasura-mardini"),
  book("SB-DASAVATHARAM", "Dasavatharam: The Ten Divine Stories of Love, Courage, and Kindness", 399, "dasavatharam"),
  book("SB-PARENTING", "Divine Parenting in the Arms of Yashoda", 399, "divine-parenting"),
  book("SB-GANESHA", "My Little Ganesha Activity Book", 299, "my-little-ganesha"),
  book("SB-NAVRATRI", "My Little Navratri Activity Book", 299, "my-little-navratri"),
  book("SB-DEEPAVALI", "Deepavali Activity Book", 299, "deepavali"),
  book("SB-BIBLE", "Bible Quotes Book", 399, "bible-quotes", "Printed book"),

  // Siddhi Buddhi: wellbeing books
  book("SB-SPEAK-HEART", "Speak from the Heart", 299, "speak-from-the-heart", "Printed book"),
  book("SB-BHARATANATYAM", "Bharatanatyam Kids Story Book", 333, "bharatanatyam-story-book"),
  book("SB-AYURVEDA", "Learn and Play Ayurveda: Kids Activity Book", 333, "learn-and-play-ayurveda"),
  book("SB-WELLBEING-30", "A 30-Day Holistic Wellbeing Activities Book", 299, "holistic-wellbeing-activities"),
  book("SB-EXPLORERS", "Little Explorer’s Big World", 299, "little-explorers-big-world"),
  book("SB-SYMBOLS", "Divine Symbols Handrawn", 222, "divine-symbols"),
  book("SB-AWAKEN", "Awaken Her Potential", 499, "awaken-her-potential"),
  book("SB-YAMA", "Yama Children Friendly Activity Book", 299, "yama-activity-book"),
  book("SB-LAWS-12", "12 Universal Laws Story Activity Book", 299, "twelve-universal-laws"),
];

/** The rest of the Siddhi Buddhi books are wellbeing books. */
export const spiritualIds = [
  "SB-GITA-12", "SB-GITA-1-2", "SB-KANDA-SASHTI", "SB-SHIVA",
  "SB-LINGASHTAKAM", "SB-MAHISHASURA", "SB-DASAVATHARAM", "SB-PARENTING",
  "SB-GANESHA", "SB-NAVRATRI", "SB-DEEPAVALI", "SB-BIBLE",
];
