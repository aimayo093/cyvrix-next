import crypto from "node:crypto";
import sharp from "sharp";

/**
 * Turns what was uploaded into a picture we are willing to keep.
 *
 * The upload itself is never stored. It is decoded and saved again as a plain
 * JPEG, which drops the place, time and phone details a camera hides in the
 * file, and anything else that was attached to it.
 */
const LONGEST_SIDE = 2048;
const MAX_PIXELS = 60_000_000;

export type Picture = { buffer: Buffer; sha256: string; sizeBytes: number; width: number; height: number };

/** By the first bytes, so nothing but these three formats ever reaches the decoder. */
function isPhoto(b: Buffer) {
  const jpeg = b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  const png = b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const webp = b.length > 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP";
  return jpeg || png || webp;
}

/** The picture to keep, or null when the file is not a photo we can read. */
export async function preparePhoto(upload: Buffer): Promise<Picture | null> {
  if (!isPhoto(upload)) return null;
  try {
    const { data, info } = await sharp(upload, { limitInputPixels: MAX_PIXELS })
      .rotate() // As the phone was held. Without this, dropping the metadata would turn pictures on their side.
      .resize({ width: LONGEST_SIDE, height: LONGEST_SIDE, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 80 })
      .toBuffer({ resolveWithObject: true });
    return { buffer: data, sha256: crypto.createHash("sha256").update(data).digest("hex"), sizeBytes: data.length, width: info.width, height: info.height };
  } catch (error) {
    // Usually a damaged file, but a fault of ours would look the same to the engineer.
    console.error("[field-services] photo could not be processed", { error: error instanceof Error ? error.message.slice(0, 200) : "error" });
    return null;
  }
}
