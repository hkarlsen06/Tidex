import { expect, test } from "bun:test";
import { isObjectionable } from "../convex/lib/shared/objectionable";

test("ordinary words and names that contain a blocked word pass", () => {
  for (const text of ["Vi tar Skyss hjem", "kyss og klem", "grape", "Thore", "torpedo", "homogen", "therapist", "Nazim", "Heineken"]) {
    expect([text, isObjectionable(text)]).toEqual([text, false]);
  }
});

test("blocked words are caught alone, inflected, and beside digits, accents and punctuation", () => {
  for (const text of ["kys", "KYS!", "kys123", "k\u00FBk", "go kill   yourself", "jævla utlending", "nettporno", "nazister", "horer", "dra_til_hore"]) {
    expect([text, isObjectionable(text)]).toEqual([text, true]);
  }
});
