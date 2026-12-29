import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { products } from "../src/server/db/seed/products.ts";

const website = "../checkout-siddhi", skip = !existsSync(website) && "checkout-siddhi is not next to this folder";

// The checkout page shows prices with these rules and the API charges with them. If they differ, orders are refused.
test("the checkout website has the same shared rules", { skip }, () => {
  for (const file of readdirSync("src/shared")) assert.equal(readFileSync(`${website}/src/shared/${file}`, "utf8"), readFileSync(`src/shared/${file}`, "utf8"), file);
});

test("the checkout website has every product's picture", { skip }, () => {
  for (const { image } of products) assert.ok(existsSync(`${website}/public${image}`), image);
});
