"""Builds the PDF export's Inter subsets.

Source: the static fonts in extras/ttf/ of Inter 4.1 (https://github.com/rsms/inter/releases/tag/v4.1,
"Version 4.001;git-9221beed3"). jsPDF prints only what a font's cmap holds and applies no OpenType
features, so the tabular digits go into the cmap and the layout tables are left out.

    python3 -m venv venv && venv/bin/pip install fonttools==4.69.1
    venv/bin/python subset.py <folder with the Inter 4.1 .ttf files> <this folder>

pdf.ts asks the fonts what they hold: a language whose labels they can't print gets an English PDF.
"""

import sys
from pathlib import Path

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont

WEIGHTS = ["Regular", "SemiBold", "Bold"]

UNICODES = [
    (0x0020, 0x007E),  # Basic Latin
    (0x00A0, 0x024F),  # Latin-1, Latin Extended-A and -B: European languages, Romanian ș ț, Vietnamese ơ ư
    (0x0259, 0x0259),  # ə
    (0x0300, 0x036F),  # combining marks, for text that arrives decomposed
    (0x0370, 0x03FF),  # Greek
    (0x0400, 0x052F),  # Cyrillic
    (0x0E3F, 0x0E3F),  # ฿
    (0x1E00, 0x1EFF),  # Latin Extended Additional: Vietnamese
    (0x2000, 0x206F),  # punctuation and the spaces number formats group with
    (0x20A0, 0x20CF),  # currency signs
    (0x2116, 0x2116),  # №
    (0x2122, 0x2122),  # ™
    (0x2212, 0x2212),  # −
]


def build(source: Path, target: Path) -> None:
    # The source's timestamp stays, so the same input gives the same bytes.
    font = TTFont(source, recalcTimestamp=False)
    glyphs = set(font.getGlyphOrder())
    for table in font["cmap"].tables:
        for digit in range(0x30, 0x3A):
            tabular = f"{table.cmap.get(digit)}.tf"
            if tabular in glyphs:
                table.cmap[digit] = tabular

    options = Options()
    options.layout_features = []
    options.drop_tables += ["GSUB", "GPOS", "GDEF"]
    options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]
    options.notdef_outline = True
    subsetter = Subsetter(options)
    subsetter.populate(unicodes=[code for first, last in UNICODES for code in range(first, last + 1)])
    subsetter.subset(font)
    font.save(target)


if __name__ == "__main__":
    source, target = Path(sys.argv[1]), Path(sys.argv[2])
    for weight in WEIGHTS:
        build(source / f"Inter-{weight}.ttf", target / f"Inter-{weight}.ttf")
