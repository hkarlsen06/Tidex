# App Store Connect

Read this guide before uploading App Store assets.

## App Store Connect access

Tidex uses the `asc` CLI for metadata, screenshot and creative-asset uploads.
Read [the workflow](../../ios/app-store/README.md) before changing or uploading App Store
assets. `bun run app-store` provides read-only plans by default. Apply with `--apply`
only when uploading is authorized. Native commands use `bun run asc <command>` and
accept `--read-only` for diagnostics. Build and test through the shared Xcode wrappers.

asc signs in through the key stored in the macOS keychain (`asc auth status`). The
README says how to store it on a new Mac. Keep credentials outside Git.

Screenshot sets can all report `COMPLETE` while individual images are stuck.
Inspect image delivery states as well as set summaries before submitting.
