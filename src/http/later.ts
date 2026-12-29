import { waitUntil } from "@vercel/functions";

/** Finishes work after the reply, such as an email the visitor doesn't wait for. Vercel would otherwise stop it halfway. */
export function later(work: Promise<unknown>) {
  waitUntil(work.catch(console.error));
}
