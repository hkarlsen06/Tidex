"use node";

import { v } from "convex/values";
import decodeHeic from "heic-decode";
import jpeg from "jpeg-js";
import type { Id } from "./_generated/dataModel";
import { internalAction } from "./_generated/server";

const JPEG_QUALITY = 88;
/** A small HEIC can unpack to gigabytes. The apps send at most 576 x 576. */
const MAX_PIXELS = 25_000_000;

/** The ICC profile in a HEIC's `colr` box, which starts with its size, `colr` and `prof`. */
function iccProfile(heic: Buffer): Buffer | null {
  const at = heic.indexOf("colrprof", 0, "latin1");
  if (at < 4) return null;
  const end = at - 4 + heic.readUInt32BE(at - 4);
  return end > at + 8 && end <= heic.length ? heic.subarray(at + 8, end) : null;
}

/** Puts the profile in the JPEG, or Display P3 pictures would show with sRGB's duller colors. */
function withProfile(image: Buffer, icc: Buffer | null): Buffer {
  const label = Buffer.from("ICC_PROFILE\0\x01\x01", "latin1");
  const size = 2 + label.length + (icc?.length ?? 0);
  if (icc === null || size > 0xffff) return image;
  const header = Buffer.from([0xff, 0xe2, size >> 8, size & 0xff]);
  // JFIF wants its own segment first, right after the two-byte start marker.
  const at = 4 + image.readUInt16BE(4);
  return Buffer.concat([image.subarray(0, at), header, label, icc, image.subarray(at)]);
}

async function heicToJpeg(heic: Buffer): Promise<Buffer> {
  const images = await decodeHeic.all({ buffer: heic });
  try {
    const [image] = images;
    if (image === undefined || image.width * image.height > MAX_PIXELS) throw new Error("No image of a usable size");
    const { width, height, data } = await image.decode();
    return withProfile(jpeg.encode({ width, height, data }, JPEG_QUALITY).data, iccProfile(heic));
  } finally {
    images.dispose();
  }
}

/**
 * Stores a JPEG copy of a HEIC file, because Chrome and Firefox can't show HEIC. Returns null
 * when the file can't be converted. The caller deletes the file it no longer needs.
 */
export const jpegCopy = internalAction({
  args: { storage_id: v.id("_storage") },
  handler: async (ctx, { storage_id }): Promise<Id<"_storage"> | null> => {
    const blob = await ctx.storage.get(storage_id);
    if (blob === null) return null;
    let converted: Buffer;
    try {
      converted = await heicToJpeg(Buffer.from(await blob.arrayBuffer()));
    } catch (error) {
      console.warn("HEIC conversion failed", error);
      return null;
    }
    return await ctx.storage.store(new Blob([new Uint8Array(converted)], { type: "image/jpeg" }));
  },
});
