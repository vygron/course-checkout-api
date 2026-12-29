import { Controller, Get, Param, Query, Req, Res, UseGuards } from "@nestjs/common";
import { brands, type BrandId } from "../config/brands.ts";
import { AdminGuard } from "../http/admin.guard.ts";
import { cookie, CurrentAdmin, PostOk, text, type Fields, type Reply, type Request } from "../http/request.ts";
import { ShopKeyGuard } from "../http/shop-key.guard.ts";
import { UserError } from "../server/errors.ts";
import { adminByToken, adminExists, listAdmins, type Admin } from "../server/services/admins.ts";
import { attention } from "../server/services/attention.ts";
import { allBumps, allProducts, allTestimonials, getSettings } from "../server/services/catalog.ts";
import { allCoupons } from "../server/services/coupons.ts";
import { listCustomers } from "../server/services/customers.ts";
import { listOrders, type OrderFilter } from "../server/services/orders.ts";
import { pictureById, savePicture } from "../server/services/pictures.ts";
import { policiesOf } from "../server/services/policies.ts";
import { razorpayKeys } from "../server/services/razorpay.ts";
import { indianDay, productSales, readRange, recentMonths, salesReport, type Site } from "../server/services/reports.ts";

const ADMIN_COOKIE = "shop_admin";
const STATUSES = ["paid", "post", "pending", "demo"];
const site = (value: unknown): Site => (typeof value === "string" && Object.hasOwn(brands, value) ? (value as BrandId) : "");
/** Until Razorpay is connected, the reports count demo orders. */
const counted = () => (razorpayKeys() ? "paid" : "demo");

/** What the admin's pages show. */
@Controller()
export class AdminController {
  /** Whether the first login was made. */
  @Get("api/admin/exists")
  @UseGuards(ShopKeyGuard)
  async exists() { return { exists: await adminExists() }; }

  @Get("api/admin/me")
  @UseGuards(ShopKeyGuard, AdminGuard)
  me(@CurrentAdmin() admin: Admin) { return admin; }

  @Get("api/admin/admins")
  @UseGuards(ShopKeyGuard, AdminGuard)
  admins() { return listAdmins(); }

  @Get("api/admin/attention")
  @UseGuards(ShopKeyGuard, AdminGuard)
  attention() { return attention(); }

  @Get("api/admin/products")
  @UseGuards(ShopKeyGuard, AdminGuard)
  products() { return allProducts(); }

  @Get("api/admin/product-sales")
  @UseGuards(ShopKeyGuard, AdminGuard)
  async sales() {
    const [everSold, thisMonth] = await Promise.all([productSales(counted(), readRange("all")), productSales(counted(), readRange(""))]);
    return { everSold, thisMonth };
  }

  @Get("api/admin/bumps")
  @UseGuards(ShopKeyGuard, AdminGuard)
  bumps() { return allBumps(); }

  @Get("api/admin/testimonials")
  @UseGuards(ShopKeyGuard, AdminGuard)
  testimonials() { return allTestimonials(); }

  @Get("api/admin/settings")
  @UseGuards(ShopKeyGuard, AdminGuard)
  settings() { return getSettings(); }

  @Get("api/admin/coupons")
  @UseGuards(ShopKeyGuard, AdminGuard)
  coupons() { return allCoupons(); }

  @Get("api/admin/customers")
  @UseGuards(ShopKeyGuard, AdminGuard)
  customers() { return listCustomers(); }

  @Get("api/admin/policies")
  @UseGuards(ShopKeyGuard, AdminGuard)
  policies(@Query("site") asked: unknown) { return policiesOf(site(asked) || "rainbow"); }

  @Get("api/admin/orders")
  @UseGuards(ShopKeyGuard, AdminGuard)
  async orders(@Query() asked: Fields) {
    const months = recentMonths(24), status = text(asked, "status");
    const filter = {
      status: (STATUSES.includes(status) ? status : "") as NonNullable<OrderFilter["status"]>,
      site: site(asked.site),
      month: months.find((m) => m.key === text(asked, "month"))?.key ?? "",
      search: text(asked, "search").slice(0, 100),
    };
    const page = Math.min(Math.max(1, Math.trunc(Number(text(asked, "page"))) || 1), 1_000_000);
    return { filter, page, months, ...(await listOrders(filter, page)) };
  }

  @Get("api/admin/dashboard")
  @UseGuards(ShopKeyGuard, AdminGuard)
  async dashboard(@Query() asked: Fields) {
    const range = readRange(text(asked, "month")), where = site(asked.site), status = counted();
    const [report, latest] = await Promise.all([
      salesReport(status, range, where), listOrders({ status, site: where, month: range.by === "day" ? range.key : "" }, 1, 6)]);
    return { demo: status === "demo", today: indianDay(), range, choices: recentMonths(24), report, latest: latest.orders };
  }

  /** Straight from the admin's browser, so the login comes in its cookie. */
  @PostOk("api/admin/upload")
  async upload(@Req() request: Request) {
    if (!(await adminByToken(cookie(request, ADMIN_COOKIE)))) throw new UserError("Please log in again.", 401);
    return { url: await savePicture(request.body) };
  }

  /** Pictures uploaded in the admin. Public. */
  @Get("media/:id")
  async media(@Param("id") id: string, @Res() reply: Reply) {
    const picture = await pictureById(id);
    if (!picture) throw new UserError("Not found.", 404);
    return reply.headers({ "content-type": "image/webp", "cache-control": "public, max-age=31536000, immutable" }).send(picture);
  }
}
