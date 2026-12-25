// The blocklist for names, usernames and messages. The server decides, and the web app checks the
// same list while typing. UserGeneratedContentFilter.swift is the iOS copy, so change both.

/** Matched anywhere, because no ordinary word contains them. */
const ANYWHERE = [
  "suicide",
  "selvmord",
  "voldtekt",
  "porno",
  "pedophil",
  "pedofil",
  "nakenbilder",
  "nigga",
  "faggot",
  "tranny",
  "tilbakestaende",
  "jodeutryddelse",
  "svarting",
  "pakkis",
];

/** Matched as whole words, because ordinary words contain them: Skyss, grape, Thore, torpedo. */
const WORDS = [
  "kys",
  "kill\\s+yourself",
  "ta\\s+livet\\s+ditt",
  "drep\\s+deg\\s+selv",
  "rape[ds]?",
  "raping",
  "rapists?",
  "porn",
  "pedos?",
  "nude\\s+pics?",
  "send\\s+nudes?",
  "nigger(?:s|e|en|ne)?",
  "homo(?:s|er|en|ene)?",
  "retard(?:s|ed)?",
  "heil\\s+hitler",
  "nazi(?:s|er|en|ene|st|sten|ster|stene)?",
  "gas\\s+the\\s+jews",
  "gass\\s+jodene",
  "neger(?:e|en|ne)?",
  "jaevla\\s+utlending(?:er)?",
  "hore(?:r|n|ne|unge|unger)?",
  "fitte(?:r|n|ne)?",
  "kuk(?:er|en|ene)?",
];

const OBJECTIONABLE = new RegExp(`${ANYWHERE.join("|")}|(?<!\\p{L})(?:${WORDS.join("|")})(?!\\p{L})`, "iu");

/** Case and accents folded, æ ø å spelled ae o a, and everything but letters and digits a space. */
export function isObjectionable(text: string | undefined): boolean {
  const normalized = (text ?? "")
    .toLowerCase()
    .replaceAll("æ", "ae")
    .replaceAll("ø", "o")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ");
  return OBJECTIONABLE.test(normalized);
}
