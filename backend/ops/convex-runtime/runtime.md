# Convex runtime packaging

`release.json` pins the official release, its assets, startup scripts, license, base image and
the Ubuntu jemalloc package by SHA-256. `build.py` verifies downloads before using them. The
file records the pinned release, and `README.md` has the upgrade steps.

## Why it is built this way

- The pin records `prerelease` and `published_at`. GitHub's `releases/latest` skips
  prereleases, so a prerelease is never found by asking for the latest; pin by tag.
- The backend image keeps the official image's startup behavior and Node runtime and replaces
  its executable and scripts with the newer official release. Mixing in a different base would
  change startup behavior that the application depends on.
- jemalloc (`libjemalloc2` from Ubuntu 24.04) reuses allocations and returns unused pages to
  the operating system. It reduces allocator retention. It does not remove live application
  state, query work or real memory leaks, so the memory caps stay (2560 MiB Paeonia, 2048 MiB
  Tidex).
  ```text
  LD_PRELOAD=/usr/local/lib/libjemalloc.so.2
  MALLOC_CONF=background_thread:true,dirty_decay_ms:1000,muzzy_decay_ms:1000
  ```
- archive.ubuntu.com answers Python's default user agent with 403, so `build.py` cannot
  download the jemalloc package. Copy `jemalloc.deb` from an earlier build directory into the
  new one; `build.py` checks its SHA-256 and skips the download.
- The dashboard image serves the official release's static export with a small Node HTTP
  server running as UID 1001. It injects only the public deployment URL through
  `__NEXT_DATA__`, and admin credentials stay in the dashboard's sign-in flow. This avoids
  pairing the newest backend with an older dashboard image or compiling a separate dashboard.
- `/version` returns `unknown` in the official precompiled binary. Release verification
  therefore hashes `/proc/<pid>/exe`, checks its source-revision label and checks the mapped
  jemalloc library. A healthy HTTP endpoint alone proves nothing.
- A newer backend upgrades the internal database schema version (133 to 134, then 135).
  Downgrading an upgraded database in place is not a recovery strategy. Rehearsals restore the
  pristine old data before starting the old engine.
- Paeonia's production storage stays S3/R2, including
  `STORAGE_MAX_INTERMEDIATE_PART_SIZE=5242880`. A physical database copy cannot switch its
  persisted S3 prefixes to local storage. The rehearsal copies all modules, files and search
  objects into a private S3 adapter with the original bucket names and prefixes, and
  substitutes test-only credentials. Production recovery checkpoints all five buckets while the
  backend is stopped, including exports and snapshot imports.
- The release lock also holds arm64 assets for a future Mac build. That build and the Mac
  development database are untested. Tidex's dev Compose images are pinned separately, and
  Paeonia's native local backend stays under its CLI.
