import type { Bump } from "../../../shared/types.ts";

/** STARTING order bumps, used once to fill an empty database. After that, edit them at /admin. */
export const bumps: Bump[] = [
  {
    id: "BUMP-AYURVEDA",
    offer: "RH-AYURVEDA",
    price: 299,
    showWith: ["RH-QUEST", "RH-SISTERS", "RH-BUNDLE"],
    title: "Yes, add the Ayurveda Ebook & Activity Book",
    text: "A 53-page companion for conscious eating and daily rhythms, perfect beside the Rainbow Plate petal.",
  },
  {
    id: "BUMP-PLATE",
    offer: "RH-PLATE",
    price: 1999,
    showWith: ["RH-QUEST", "RH-SISTERS", "RH-BUNDLE"],
    title: "Yes, add The Rainbow Plate Course",
    text: "9 conscious-eating habits with 9 badges, video lessons, rainbow nutrition guides and the My Happy Plate! workbook.",
  },

  // PLACEHOLDERS: the client has not chosen Siddhi Buddhi offers yet, so these use normal prices.
  {
    id: "BUMP-WELLBEING-30",
    offer: "SB-WELLBEING-30",
    price: 299,
    showWith: ["SB-*"],
    title: "Yes, add the 30-Day Holistic Wellbeing Activities Book",
    text: "A magical 30-day journey book for children to grow in health, happiness & holistic wellbeing.",
  },
  {
    id: "BUMP-QUEST",
    offer: "RH-QUEST",
    price: 2999,
    showWith: ["SB-TAMIL-L1", "SB-TELUGU-L1", "SB-MALAYALAM-L1"],
    title: "Yes, add The Rainbow Lotus Quest",
    text: "An 11-day journey for children aged 3+ from Rainbow Holystic: 12 life skills through play, badges and joyful Team Quests.",
  },
  {
    id: "BUMP-YAMA",
    offer: "SB-YAMA",
    price: 299,
    showWith: ["SB-*"],
    title: "Yes, add the Yama Children Friendly Activity Book",
    text: "A joyful introduction to the Five Yamas for children: Kindness, Truth, Respect, Wise Choices and Gratitude.",
  },
];
