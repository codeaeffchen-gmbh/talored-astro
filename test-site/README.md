# Talored test site

Astro site for testing `@talored/astro` (the package in the repo root): its schemas are pushed to the local CMS and its pages are built from CMS content. Schema: `talored.config.ts` (blocks `hero`, `richText`, `faq`; content types `page`, `blogPost`, `teamMember`; globals `settings`, `mainMenu` (`defineMenu`) and `site` (`defineSiteSettings`)). The CMS (app repo) seeds the same schema from `database/seeders/data/bakery-schema.json`; regenerate it with `npx talored schema print` here.

## Setup

Runs on the host (Node 22+), not inside ddev.

```sh
npm run setup                  # builds the package (repo root) and installs it here (copied, not symlinked)
cp .env.example .env           # fill in the tokens
export NODE_EXTRA_CA_CERTS="$(mkcert -CAROOT)/rootCA.pem"   # trust https://talored.ddev.site
```

Tokens come from the CMS (`ddev artisan talored:token …` in the app repo): a management token for schema push, a delivery or preview token for builds.

## Build against the local CMS

```sh
npm run schema:push            # dry run + push (breaking changes need: npx talored schema push --force)
npm run build                  # astro build against TALORED_API_URL
npm run preview
```

- With a **delivery token** the build contains published content (the current release).
- With a **preview token** it contains drafts (the current revision).
- `TALORED_RELEASE=3` / `TALORED_REVISION=42` pin a build to exactly that state.

## Without the CMS

`scripts/mock-api.mjs` is a small stand-in for the Delivery API (tokens `mock-delivery` and `mock-preview`): German and English (home page and 404 page translated, the rest falls back to German), a main menu, site settings and two redirects. `build:mock` checks the pages, `<Seo>` output, 404 pages, `.htaccess`, sitemap and robots.txt.

```sh
npm run build:mock             # builds with both tokens and checks the output
npm run check                  # astro check (content sync against the mock API)
npm run mock-api               # serve it on http://127.0.0.1:4322 for `astro dev`
```

## Integration test against a real CMS

`scripts/cms-build.mjs` builds against a CMS seeded with the bakery demo (fixed local tokens `talored_dev_*`) and checks the pages, in three phases with CMS changes in between: `initial` (preview + delivery), `published` (after `talored:publish`, full sync) and `incremental` (after one changed page, incremental sync). The app repo's CI runs it (`.github/workflows/integration.yml`); locally: `TALORED_API_URL=… node scripts/cms-build.mjs initial`.
