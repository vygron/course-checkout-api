import { Catch, HttpException, type ArgumentsHost, type ExceptionFilter } from "@nestjs/common";
import { UserError } from "../server/errors.ts";
import { Refusal } from "../server/services/place-order.ts";
import type { Reply } from "./request.ts";

/** Shows the message of a UserError. Every other error is logged, and the visitor sees a general message. */
@Catch()
export class ErrorFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const reply = host.switchToHttp().getResponse<Reply>();
    if (error instanceof UserError) return reply.status(error.status).send({ error: error.message, ...(error instanceof Refusal && error.more) });
    // Wrong addresses, bodies that are too large and the like
    const status = error instanceof HttpException ? error.getStatus() : Number((error as { statusCode?: unknown } | null)?.statusCode);
    if (status >= 400 && status < 500) return reply.status(status).send({ error: status === 404 ? "Not found." : status === 413 ? "That is too large to send." : "That request can’t be used." });
    console.error(error);
    return reply.status(500).send({ error: "Something went wrong. Please try again." });
  }
}
