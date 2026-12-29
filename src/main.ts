// Vercel only starts a file that imports NestJS itself
import "@nestjs/core";
import { createApp } from "./create-app.ts";

// Better to stop here than to open a shop that half works
const needed = ["SHOP_API_KEY", "DATABASE_URL", "API_URL", "CHECKOUT_URL"];
const missing = process.env.NODE_ENV === "development" ? [] : needed.filter((name) => !process.env[name]);
if (missing.length) {
  console.error(`Please set ${missing.join(", ")}. See .env.example.`);
  process.exit(1);
}

async function start() {
  const app = await createApp();
  const port = Number(process.env.PORT) || 3003;
  await app.listen(port, "0.0.0.0");
  console.log(`Checkout API is running on port ${port}`);
}
// Not awaited: Vercel finishes loading this file before it lets the server listen
void start();
