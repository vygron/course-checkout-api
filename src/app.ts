import "reflect-metadata";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { ErrorFilter } from "./http/error.filter.ts";
import type { Request } from "./http/request.ts";
import { AdminFormsController } from "./routes/admin-forms.controller.ts";
import { AdminController } from "./routes/admin.controller.ts";
import { CheckoutController } from "./routes/checkout.controller.ts";
import { CustomerController } from "./routes/customer.controller.ts";
import { PaymentsController } from "./routes/payments.controller.ts";
import { ShopController } from "./routes/shop.controller.ts";
import { SsoController } from "./routes/sso.controller.ts";
import { MAX_PICTURE } from "./server/services/pictures.ts";

@Module({ controllers: [ShopController, CustomerController, CheckoutController, PaymentsController, SsoController, AdminController, AdminFormsController] })
class AppModule {}

export async function createApp() {
  const adapter = new FastifyAdapter({ bodyLimit: 1024 * 1024 });
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, adapter, { bodyParser: false, logger: ["error", "warn"] });
  const fastify = adapter.getInstance();

  // Broken or missing JSON counts as an empty body. The exact bytes are kept for checking Razorpay's signature.
  fastify.addContentTypeParser("application/json", { parseAs: "buffer" }, (request: Request, body: Buffer, done: (error: null, value: unknown) => void) => {
    request.rawBody = body;
    let value: unknown = null;
    try {
      value = JSON.parse(body.toString("utf8"));
    } catch { /* stays empty */ }
    done(null, value);
  });
  fastify.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string" }, (request: Request, body: string, done: (error: null, value: unknown) => void) => {
    request.form = new URLSearchParams(body);
    done(null, Object.fromEntries(request.form));
  });
  // Pictures for the admin
  fastify.addContentTypeParser("*", { parseAs: "buffer", bodyLimit: MAX_PICTURE }, (_: Request, body: Buffer, done: (error: null, value: unknown) => void) => done(null, body));

  fastify.addHook("onRequest", (_request, reply, done) => {
    reply.headers({ "cache-control": "no-store", "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "no-referrer" });
    if (process.env.NODE_ENV === "production") reply.header("strict-transport-security", "max-age=31536000");
    done();
  });
  app.useGlobalFilters(new ErrorFilter());
  app.enableShutdownHooks();
  return app;
}
