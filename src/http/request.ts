import { applyDecorators, createParamDecorator, HttpCode, Post, type ExecutionContext } from "@nestjs/common";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { Admin } from "../server/services/admins.ts";

export type Request = FastifyRequest & { rawBody?: Buffer; form?: URLSearchParams; admin?: Admin };
export type Reply = FastifyReply;
export type Fields = Record<string, unknown>;

/** NestJS answers a POST with 201 unless told otherwise. The websites expect 200. */
export const PostOk = (path?: string) => applyDecorators(Post(path), HttpCode(200));

const requestOf = (context: ExecutionContext) => context.switchToHttp().getRequest<Request>();
const asFields = (value: unknown): Fields => (value && typeof value === "object" && !Buffer.isBuffer(value) ? (value as Fields) : {});

/** The body as fields. Anything else that was sent counts as empty. */
export const FieldsOf = createParamDecorator((_: unknown, context: ExecutionContext) => asFields(requestOf(context).body));

/** The customer's login token, which the websites' servers send as "Authorization: Bearer …". */
export const Bearer = createParamDecorator((_: unknown, context: ExecutionContext) => requestOf(context).headers.authorization?.replace(/^Bearer /, "") ?? "");

/** A sent form with every value, also when a name is there more than once, as with tick boxes. */
export const Form = createParamDecorator((_: unknown, context: ExecutionContext) => requestOf(context).form ?? new URLSearchParams());

/** The logged-in admin, on routes with the AdminGuard. */
export const CurrentAdmin = createParamDecorator((_: unknown, context: ExecutionContext) => requestOf(context).admin);

export const text = (fields: Fields, name: string) => (typeof fields[name] === "string" ? fields[name] : "");

export function cookie(request: Request, name: string) {
  for (const part of (request.headers.cookie ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return "";
}

export const isOnline = () => process.env.NODE_ENV !== "development";

/** Private cookie: scripts can't read it, and other websites can't send it along with their own requests. */
export function setCookie(reply: Reply, name: string, value: string, maxAge: number) {
  reply.header("set-cookie", `${name}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${isOnline() ? "; Secure" : ""}`);
}
