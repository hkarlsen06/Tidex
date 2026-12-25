import boldUrl from "./fonts/Inter-Bold.ttf?url";
import regularUrl from "./fonts/Inter-Regular.ttf?url";
import semiboldUrl from "./fonts/Inter-SemiBold.ttf?url";
import type { PdfFonts } from "./pdf";

async function binary(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`font ${url}: ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return out;
}

/** The PDF's fonts. They load on the first PDF export, not with the app. */
export async function loadPdfFonts(): Promise<PdfFonts> {
  const [regular, semibold, bold] = await Promise.all([binary(regularUrl), binary(semiboldUrl), binary(boldUrl)]);
  return { regular, semibold, bold };
}

/** The app icon as a PNG data URL for the PDF letterhead; null if the browser cannot draw it. */
export async function loadLogo(): Promise<string | null> {
  const size = 96;
  try {
    const image = new Image();
    image.src = "/favicon.svg";
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    canvas.getContext("2d")!.drawImage(image, 0, 0, size, size);
    return canvas.toDataURL("image/png");
  } catch {
    return null;
  }
}
