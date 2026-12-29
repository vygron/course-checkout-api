import { Controller, Get, Header, Query } from "@nestjs/common";
import { brands, type BrandId } from "../config/brands.ts";
import { checkoutUrl } from "../config/clients.ts";
import { query } from "../server/db/client.ts";
import { UserError } from "../server/errors.ts";
import { siteCatalog } from "../server/services/catalog.ts";

@Controller()
export class ShopController {
  /** What the landing pages show. Public: never holds course or download links. */
  @Get("api/catalog")
  @Header("cache-control", "public, s-maxage=10, stale-while-revalidate=30")
  catalog(@Query("brand") brand: unknown) {
    if (typeof brand !== "string" || !Object.hasOwn(brands, brand)) throw new UserError("Unknown brand");
    return siteCatalog(brand as BrandId, checkoutUrl());
  }

  /** For the hosting company, to see that the API and its database work. */
  @Get("health")
  async health() {
    await query("select 1");
    return { ok: true };
  }
}
