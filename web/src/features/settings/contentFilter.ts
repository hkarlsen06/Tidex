// UserGeneratedContentFilter.swift: the client-side blocklist for names and usernames.
const PATTERNS = [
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
].map((pattern) => new RegExp(pattern, "i"));

/** Case and diacritics folded, æ ø å spelled ae o a, everything but letters and digits a space. */
function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replaceAll("æ", "ae")
    .replaceAll("ø", "o")
    .replaceAll("å", "a")
    .replace(/[^A-Za-z0-9]+/g, " ");
}

export const containsBlockedText = (text: string) => {
  const normalized = normalize(text);
  return PATTERNS.some((pattern) => pattern.test(normalized));
};
