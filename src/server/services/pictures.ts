import sharp from "sharp";
import { query } from "../db/client.ts";
import { UserError } from "../errors.ts";

export const MAX_PICTURE = 4 * 1024 * 1024;

/** Keeps a smaller WebP copy of an uploaded picture and returns its address on the checkout website. */
export async function savePicture(bytes: unknown) {
  const wrong = new UserError("That file isn’t a picture we can use. Please choose a JPG, PNG or WebP.", 415);
  if (!Buffer.isBuffer(bytes) || !bytes.length) throw wrong;
  const small = await (async () => {
    const picture = sharp(bytes);
    const { format } = await picture.metadata();
    if (!["jpeg", "png", "webp", "gif", "heif"].includes(format ?? "")) throw wrong;
    return picture.rotate().resize({ width: 1400, height: 1400, fit: "inside", withoutEnlargement: true }).webp({ quality: 84 }).toBuffer();
  })().catch(() => { throw wrong; });
  const [{ id }] = await query<{ id: string }>("insert into shop.media (bytes) values ($1) returning id", [small]);
  return `/media/${id}`;
}

export async function pictureById(id: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const [file] = await query<{ bytes: Uint8Array }>("select bytes from shop.media where id::text = $1", [id]);
  return file ? Buffer.from(file.bytes) : null;
}
