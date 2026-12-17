/** Runs in the browser only. */

const LONGEST_SIDE = 2048;
const MAX_BYTES = 4 * 1024 * 1024;

/** What to say when shrinkPhoto gives nothing. */
export const TOO_LARGE = `This phone could not open that file to shrink it, and it is too large to send as it is. Use a JPEG or PNG of ${MAX_BYTES / 1024 / 1024} MB or smaller.`;

/**
 * Shrinks a photo on the phone, so it sends on a weak signal. Drawing it again
 * also leaves out where it was taken; the server does the same for every photo.
 * Null when this browser cannot open it and it is too large to send as it is.
 */
export async function shrinkPhoto(file: File): Promise<Blob | null> {
  try {
    const image = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, LONGEST_SIDE / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no canvas");
    // See-through parts would otherwise turn black.
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    image.close();
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
    if (blob) return blob;
  } catch {
    // This browser cannot open it. The server may still be able to.
  }
  return file.size <= MAX_BYTES ? file : null;
}
