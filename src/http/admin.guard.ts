import { Injectable, type CanActivate, type ExecutionContext } from "@nestjs/common";
import { UserError } from "../server/errors.ts";
import { adminByToken } from "../server/services/admins.ts";
import type { Request } from "./request.ts";

/** Only for a logged-in admin. The admin website's server sends the login as "Authorization: Bearer …". */
@Injectable()
export class AdminGuard implements CanActivate {
  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<Request>();
    const admin = await adminByToken(request.headers.authorization?.replace(/^Bearer /, "") ?? "");
    if (!admin) throw new UserError("Please log in again.", 401);
    request.admin = admin;
    return true;
  }
}
