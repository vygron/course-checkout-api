import { Injectable, type CanActivate, type ExecutionContext } from "@nestjs/common";
import { timingSafeEqual } from "node:crypto";
import { hashToken } from "../server/auth/passwords.ts";
import { UserError } from "../server/errors.ts";
import type { Request } from "./request.ts";

/** Only our own websites may use these endpoints. Their servers send the shared SHOP_API_KEY; browsers never see it. */
@Injectable()
export class ShopKeyGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const key = process.env.SHOP_API_KEY;
    if (!key) {
      if (process.env.NODE_ENV === "development") return true; // nothing to set up on your own computer
      throw new UserError("The shop is not open yet. Please try again later.", 503);
    }
    const given = context.switchToHttp().getRequest<Request>().headers["x-shop-key"];
    if (!timingSafeEqual(Buffer.from(hashToken(typeof given === "string" ? given : "")), Buffer.from(hashToken(key)))) throw new UserError("Not allowed.", 403);
    return true;
  }
}
