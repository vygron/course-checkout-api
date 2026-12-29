import type { BrandId } from "../config/brands.ts";

/** The pages a shop needs, in the order the footer shows them. The key is the end of the address: /policies/privacy */
export const POLICIES = {
  contact: "Contact us",
  shipping: "Shipping and delivery",
  refunds: "Refunds and cancellations",
  terms: "Terms and conditions",
  privacy: "Privacy policy",
} as const;
export type PolicyKind = keyof typeof POLICIES;
export const policyKinds = Object.keys(POLICIES) as PolicyKind[];

/** A place the owner still has to fill in, such as [your address]. */
export const GAP = /\[[^\]]+\]/;

const shops: Record<BrandId, { name: string; contact: string; digital: string }> = {
  rainbow: {
    name: "Rainbow Holystic Foundation",
    contact: "- Instagram: @rainbowholysticfoundation",
    digital: "Digital journeys, courses and ebooks are final sale. If you ever have an access problem, we will fix it for you.",
  },
  siddhi: {
    name: "Siddhi Buddhi",
    contact: "- WhatsApp: +64 211586238\n- Email: siddhibuddhi108@gmail.com\n- Instagram: @siddhibuddhi108",
    digital: "[Can a digital kit or ebook be refunded after it is bought? Write your rule here.] If you ever have an access problem, we will fix it for you.",
  },
};

/**
 * Starting wording, shown only in the admin until the owner has checked it. It says only what the shop
 * really does; everything we don't know is in [brackets], and a page with brackets can't be published.
 */
export function policyDraft(brand: BrandId, kind: PolicyKind, shippingFee: number): string {
  const { name, contact, digital } = shops[brand];
  const drafts: Record<PolicyKind, string> = {
    contact: `We are happy to help with any question about our courses, books and your order.

${contact}
- Business name: [registered business name]
- Address: [full postal address]
- Phone: [phone number]

We usually reply within [number] working days. Please include your order number if you have one.`,
    shipping: `# Digital products

Courses, kits and ebooks are not posted. After your payment you can open them from the order page, and from "My library" in your account if you were logged in when you ordered.

# Printed books

We post printed books to addresses within India. Shipping costs ₹${shippingFee} for each order and is shown before you pay.

- We post your order within [number] working days.
- Delivery usually takes [number] to [number] days after that.
- When your order is posted, you can see it under "My orders" in your account, with the tracking number if there is one.

# Something wrong with your parcel?

If your book has not arrived or is damaged, please message us within [number] days with your order number.`,
    refunds: `# Digital products

${digital}

# Printed books

- [Can a printed book be returned? Within how many days, and who pays the postage?]
- If a book arrives damaged, or is not the one you ordered, message us within [number] days with a photo and we will [replace it or refund you].

# Cancelling an order

[Can an order for a printed book be cancelled before it is posted?]

# How refunds are paid

Approved refunds go back to the way you paid, within [number] working days.`,
    terms: `These terms apply when you use this website or buy from ${name}.

# Your order

Prices are in Indian rupees (₹). [Say whether prices include tax.] Your order is confirmed when your payment is received. If we can't provide something you paid for, we will refund it.

# Using our courses and books

What you buy is for you and your own family. Please don't copy, share or sell the videos, books, worksheets or course links.

# Your account

Please keep your password private, and tell us if you think someone else is using your account. The same account works on Rainbow Holystic Foundation and Siddhi Buddhi.

# About our content

Our courses and books are for learning and wellbeing. They do not replace advice from a doctor or another professional. Activities for children should be done with an adult.

# The law

These terms follow the laws of [country and state]. Questions? Please see our contact page.`,
    privacy: `This page explains what ${name} keeps about you, and why.

# What we collect

- Your name, email address and phone number, when you order or make an account.
- Your delivery address, when you order a printed book or save an address.
- What you ordered and when.

# Why we need it

We use it to deliver your order, to help you when you message us, and to keep your account working. We do not sell your details.

# Payments

Payments are handled by Razorpay. We never see or keep your card number, UPI PIN or bank password.

# Who else handles your details

- Razorpay, for payments.
- The companies that host our website and database and send our emails.
- The courier, when we post a printed book.

Rainbow Holystic Foundation and Siddhi Buddhi share one checkout and one customer account system.

# Cookies

We use only the cookies needed to keep you logged in and to complete your order. Your cart is remembered in your own browser. Videos on our pages come from YouTube, which may set its own cookies when you play them.

# Your choices

You can change your name, phone number and addresses in your account. To get a copy of your details or have them deleted, please message us. We keep order records for [number] years because of tax rules.

Questions about privacy: [name and email of the person responsible]`,
  };
  return drafts[kind];
}
