"""Compile extension resources and Swift symbols from the same slice of the app catalog."""

import json
import os
import plistlib
from pathlib import Path
import subprocess
import tempfile


# FriendsAPIClient and UserFacingError compile into all three extensions.
shared = (
    "share.error.", "share.recipient.", "common.error.", "profile.errors.",
    "calendar.subscription.error.already_active", "data.export.error.network",
)
prefixes = shared + {
    "TidexShiftWidgetExtension": ("widget.", "salute.", "sharing.time.yourTime", "common.yesterday"),
    "TidexShareExtension": ("share.",),
    "TidexSiriIntents": (),
}[os.environ["TARGET_NAME"]]

source = Path(os.environ["SCRIPT_INPUT_FILE_0"])
catalog = json.loads(source.read_bytes())
catalog["strings"] = {
    key: entry for key, entry in catalog["strings"].items() if key.startswith(prefixes)
}

with tempfile.TemporaryDirectory() as directory:
    subset = Path(directory) / source.name
    subset.write_text(json.dumps(catalog))
    subprocess.run([
        "xcrun", "xcstringstool", "generate-symbols", subset, "--language", "swift",
        "--output-directory", os.environ["DERIVED_FILE_DIR"],
    ], check=True)
    subprocess.run([
        "xcrun", "xcstringstool", "compile", subset, "--serialization-format", "binary",
        "--output-directory", directory,
    ], check=True)

    outputs = Path(os.environ["SCRIPT_OUTPUT_FILE_LIST_0"]).read_text().splitlines()
    destinations = [Path(line) for line in outputs if Path(line).suffix == ".lproj"]
    locales = {locale.name for locale in Path(directory).glob("*.lproj")}
    mismatch = locales.symmetric_difference(path.name for path in destinations)
    if mismatch:
        raise SystemExit(f"error: Update extension-strings.xcfilelist for {sorted(mismatch)}")

    for destination in destinations:
        locale = Path(directory) / destination.name
        destination.mkdir(exist_ok=True)
        (destination / "Localizable.strings").write_bytes((locale / "Localizable.strings").read_bytes())
        # Replace stale plurals when the last plural key leaves this target.
        plurals = locale / "Localizable.stringsdict"
        (destination / plurals.name).write_bytes(
            plurals.read_bytes() if plurals.exists() else plistlib.dumps({}, fmt=plistlib.FMT_BINARY)
        )
