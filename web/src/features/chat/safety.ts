// The server's isObjectionable (backend/convex/lib/messaging.ts), checked while typing so the
// composer can say why a message can't be sent, as UserGeneratedContentFilter does on iOS.
// The server stays authoritative; keep the list in step with it.

const OBJECTIONABLE = new RegExp(
  [
    "kys",
    "kill\\s+yourself",
    "suicide",
    "selvmord",
    "ta\\s+livet\\s+ditt",
    "drep\\s+deg\\s+selv",
    "rape",
    "rapist",
    "voldtekt",
    "voldtektsmann",
    "porn",
    "pornography",
    "porno",
    "pedophile",
    "pedofil",
    "pedo",
    "nude\\s+pics?",
    "send\\s+nudes?",
    "send\\s+nakenbilder",
    "nakenbilder",
    "nigger",
    "nigga",
    "faggot",
    "homo",
    "tranny",
    "retard",
    "tilbakestaende",
    "heil\\s+hitler",
    "nazi",
    "nazist",
    "gas\\s+the\\s+jews",
    "gass\\s+jodene",
    "jodeutryddelse",
    "neger",
    "svarting",
    "pakkis",
    "jaevla\\s+utlending",
    "hore",
    "fitte",
    "kuk",
  ].join("|"),
  "i",
);

export function containsBlockedText(text: string): boolean {
  const normalized = text
    .toLowerCase()
    .replaceAll("æ", "ae")
    .replaceAll("ø", "o")
    .replaceAll("å", "a")
    .replace(/[^\p{L}\p{N}]+/gu, " ");
  return normalized.trim() !== "" && OBJECTIONABLE.test(normalized);
}

export const MAX_BODY = 5000;
/** Length as the server counts it: code points of the trimmed body. */
export const bodyLength = (text: string) => [...text.trim()].length;
