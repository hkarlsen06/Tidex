# App Store Connect

Read this guide before uploading App Store assets.

## App Store Connect access

Tidex uses the pinned `asc` CLI for metadata, screenshot and creative-asset uploads.
Read [the workflow](../../ios/app-store/README.md) before changing or uploading App Store
assets. `bun run app-store` provides read-only plans by default. Apply with `--apply`
only when uploading is authorized. Native commands use `bun run asc <command>` and
accept `--read-only` for diagnostics. Build and test through the shared Xcode wrappers.

The ignored `ios/app-store/.env` symlink points to
`/Users/hkarlsen06/Documents/Privat/Utviklernøkler/Secrets/Tidex/asc.env`, with
`ASC_KEY_ID`, `ASC_ISSUER_ID` and `ASC_PRIVATE_KEY_PATH`. Recreate it or load the
existing credentials before asking for keys. Keep credentials outside Git.

Screenshot sets can all report `COMPLETE` while individual images are stuck.
Inspect image delivery states as well as set summaries before submitting.
