---
name: tidex-marketing
description: The tidex.no site in marketing/, its Cloudflare Pages deploy, and Terms of Service or Privacy Policy changes. Use before changing marketing/, legal copy, or the root package.json scripts.
---

# Tidex marketing site

The Cloudflare Pages project `tidex` builds `tidex.no` from committed `main` (root dir `marketing`), so a push to `main` is a deploy. It overwrites any direct upload made with `bun run pages:deploy:marketing`. Keep the root `prepare` script as `husky || true`, because Pages runs its own `npm install` at the repo root and fails without husky.

## Legal policy updates

When you change the Terms of Service or Privacy Policy copy, update the client-facing version references in the same change, so every client, including the iOS re-acceptance check and the localized public pages, picks up the new version. Bump the dates in:

- `marketing/lib/i18n/dictionaries/legal.en.ts`
- `marketing/lib/i18n/dictionaries/legal.no.ts`
- `marketing/public/legal/version.json`
- `marketing/public/en/version.json`
- `marketing/public/no/version.json`

Leave `ios/TidexApp/App/TermsVersion.swift` alone. Its version is only a fallback for when the manifest can't be fetched.

A manifest bump makes every iOS user accept the policy again on next launch. For an edit that only discloses existing processing or follows a product change, ask Hjalmar whether to bump the manifests or only `lastUpdatedDate`. The Terms page date (2026-09-30) is newer than `termsVersionDate` (2026-05-30) on purpose, so leave that gap alone.

## Maintenance screen

`marketing/public/app-config.json` gates the iOS and web apps, so a push of it to `main` goes live for every user. `"maintenance": true` puts both apps behind the maintenance screen, and they pick it up within a minute. To show your own text instead of the standard one, add `"maintenanceMessage": {"en": "...", "nb": "..."}`. Readers whose app is in Norwegian get `nb` and everyone else `en`. Keep `maintenance` a boolean, because older iOS builds fail to read the whole file otherwise and stop obeying the gate. Remove the message when you turn maintenance off, so an old text can't come back with the next maintenance.
