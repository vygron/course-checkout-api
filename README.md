# Checkout API

NestJS on Fastify. The shop's backend, and one login for every website.

    npm install
    npm run dev      # http://localhost:3003
    npm test         # builds first, then runs every test

Settings are explained in `.env.example`.

`checkout-siddhi` shows the checkout and the admin, and gets everything from here. The landing pages use it for the login, the cart and the account.

**Put this API online before deploying the new `checkout-siddhi`.** That website can't build or work without it.

Without `DATABASE_URL`, data is in `.data/db`, which one program can open at a time. `src/server/db/seed/` only fills a brand-new
database. There is no migration tool: add to `src/server/db/schema.ts`, which runs at every start and must be safe to repeat.

## Going online

1. This API runs on Vercel as `course-checkout-api`; a push to `master` puts it online. `overrides` in `package.json` keeps
   `path-to-regexp` at 8 for `@fastify/middie`, because version 9 can't start on Vercel. Wrap work done after a reply in `later()`.
   Don't add `src/app.ts`, `src/index.ts` or `src/server.ts`: Vercel would start that file instead of `src/main.ts`.
2. Set everything in `.env.example`. Copy no settings to `checkout-siddhi` except `API_URL` and `SHOP_API_KEY`.
3. In Razorpay, set the webhook to `<API_URL>/api/payments/webhook`, event `order.paid`.

## Where things are

    src/
      main.ts, create-app.ts   start-up, body parsing, security headers
      routes/           the addresses, one controller for each area
      http/             shop key check, cookies, error replies
      pages/            the login pages, plain HTML without scripts
      config/           brands, and the websites that may use the login (clients.ts)
      server/           services, passwords and database
      shared/           prices, buyer checks and types. Copy every change to checkout-siddhi/src/shared

Throw `UserError` for messages the visitor should see. Every other error is logged and replaced with a general message.
Relative imports end in `.ts`. Create POST routes with `@PostOk`, because NestJS answers 201 otherwise.

## Connecting a website to the login

Add it to `src/config/clients.ts`. Its server then does this:

1. **Log in**: make a random `code_verifier` and `state`, keep both in a private cookie, and redirect to
   `<API_URL>/sso/authorize?client=…&redirect_uri=<website>/auth/callback&state=…&code_challenge=…&code_challenge_method=S256`.
   The challenge is the base64url SHA-256 of the verifier.
2. **`/auth/callback`**: check that `state` matches the cookie, then `POST /api/sso/token` with the header `x-shop-key` and
   `{ client, code, code_verifier, redirect_uri }`. Keep the `token` it returns in a private cookie. The code works once, for one minute.
3. **Every request**: `GET /api/customer/me` with `x-shop-key` and `Authorization: Bearer <token>`. A 401 means logged out.
4. **Log out**: `POST /api/customer/logout` with the same headers. It logs out of every website in that browser.

Add `&prompt=none` to check quietly: without a login the visitor comes straight back with `error=login_required`.
Add `&prompt=login` for "Not you?".

## What a landing page needs from the shop

- `GET /api/catalog?brand=rainbow|siddhi`: products, offers, testimonials and policies. Public, never holds course links.
- `POST /api/checkout/start` with `x-shop-key`, the customer's token if there is one, and `{ brand, items, offers }`, where the last two
  are IDs with commas between them. Send the visitor to `<CHECKOUT_URL>/checkout/enter?ticket=…` within a minute.
- `GET /api/customer/cart`, and `POST /api/customer/cart/add | cart/remove` with `{ id }`: the cart saved in the customer's account, the same on every
  website. A finished order takes its products out.
- `GET /api/customer/me`: the account with its orders, course links and addresses.
- `POST /api/customer/profile | password | addresses | addresses/remove`.

## Admin

`/api/admin/*` needs both `x-shop-key` and an admin login. Put `@UseGuards(ShopKeyGuard, AdminGuard)` on every new address;
`tests/admin.test.ts` fails when one is left open.
