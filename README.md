# @talored/astro

Astro integration for the Talored CMS: schema helpers, a Content Layer loader, `<Blocks>` / `<RichText>` components and the `talored` CLI. Contract with the CMS: the schema format (`docs/schema-format.md` in the Talored app repo) and the [OpenAPI spec](openapi/v1.yaml) (a copy; the app repo holds the source of truth).

## Setup

```sh
npm install @talored/astro
npx talored init          # talored.config.ts, src/content.config.ts, astro.config.mjs (talored()
                          # integration), routes, example block, .github/workflows/talored.yml
npx talored init --deploy=rsync   # … plus an example deploy job (rsync | ftp | hook)
```

Builds on publish run in GitHub Actions through our reusable workflow: see [docs/deploy.md](docs/deploy.md).

`talored init` never overwrites files. Run it again after adding routable content types to get their route files.

## Schemas

Schemas live in the repo, next to the components:

```ts
// src/blocks/hero/hero.schema.ts
import { defineBlock, f } from '@talored/astro/schema';

export default defineBlock({
    name: 'hero',
    fields: {
        headline: f.text({ label: 'Headline', required: true, max: 80 }),
        background: f.select({ options: ['peach', 'lavender'], default: 'lavender' }),
        buttonLink: f.link(),
    },
});
```

```ts
// talored.config.ts
import { defineConfig, defineContentType, f } from '@talored/astro/schema';
import hero from './src/blocks/hero/hero.schema';

export default defineConfig({
    contentTypes: [
        defineContentType({ name: 'page', routable: true, path: '/{slug}', fields: { body: f.blocks({ allowed: [hero] }) } }),
    ],
    globals: [],
});
```

Page trees: `defineContentType({ name: 'page', routable: true, tree: true, path: '/{slug}', … })`. Editors arrange the pages by drag and drop in the CMS; `{slug}` becomes the slugs of the parents and the page (`/leistungen/webdesign`), computed by the CMS like every URL.

Field helpers: `f.text`, `f.textarea`, `f.richtext({ marks, nodes })`, `f.number`, `f.boolean`, `f.date`, `f.select({ options })`, `f.asset`, `f.link`, `f.group({ fields })`, `f.list({ fields })`, `f.blocks({ allowed })`, `f.reference({ to, multiple })`. Common options: `label`, `help`, `required`, `default`, `renamedFrom`.

Blocks used in `f.blocks({ allowed: [...] })` are pushed automatically. Pass block definitions (not names) to `allowed` to get typed block data.

## CLI

```sh
npx talored schema print              # the JSON sent to the CMS
npx talored schema push --dry-run     # report only
npx talored schema push               # dry run, then apply non-breaking changes
npx talored schema push --force       # also apply breaking changes
```

Every push is checked as a dry run first. Each change is printed with the number of affected entries; breaking ones (data would become orphaned or invalid, never deleted) are marked and need `--force`.

## Loading content

```ts
// src/content.config.ts
import { taloredCollections } from '@talored/astro/loader';
import config from '../talored.config';

export const collections = taloredCollections(config);
```

One collection per content type (entry ID as ID) and per global (locale as ID). `entry.data` has `id`, `type`, `locale`, `title`, `slug`, `parent` (page trees), `url` (computed by the CMS), `content` (your fields, typed), `version`, `schemaVersion`, `updatedAt`.

```astro
---
// src/pages/[...slug].astro
import { getCollection } from 'astro:content';
import { urlToParams } from '@talored/astro';
import { Blocks, RichText } from '@talored/astro/components';
import Hero from '../blocks/hero/Hero.astro';

export async function getStaticPaths() {
    const pages = await getCollection('page');
    return pages.map((page) => ({ params: urlToParams(page.data.url), props: { page } }));
}

const { page } = Astro.props;
---
<Blocks blocks={page.data.content.body} components={{ hero: Hero }} />
```

For other routes use `routeParams(entry.data.url, '/blog/[slug]')` (returns `null` for URLs that don't fit the route). URLs are only computed by the CMS; never build them yourself.

### What the loader adds

The API returns raw IDs. The loader resolves them against the whole content state of the build:

| Field | Value in Astro |
|---|---|
| `link` | the stored link plus `href` (entry URL incl. `#anchor`, or the external URL) |
| `reference` | `{ id, collection, url }`; use `getEntry(ref.collection, ref.id)` |
| `asset` | `{ id, url, filename, mimeType, width, height, alt, focalPoint }` (`GET /v1/assets`, fetched once per build) |
| rich text `link` mark with `entry` | `attrs.href` added |
| rich text `image` node | `attrs.src`, `width`, `height`, `alt` added |

`href`s and reference `url`s include Astro's `base` (preview builds: `/_preview`); `entry.data.url` stays the route path (Astro adds the base to routes itself).

Assets the build may not see (deleted, or only used by unpublished content in a delivery build) become `null` plus a build warning.

Links to entries that are not part of the build (unpublished, deleted) or not routable become `href: null` / `null` plus a **build warning** naming the entry and field path. Blocks the local schema does not allow are skipped with a warning.

### Incremental sync

Builds keep Astro's data store (`.astro/data-store.json`; in CI the reusable workflow caches it). The loader remembers per collection which state it synced and fetches only what changed since (`updated_since`):

- **Same release / revision** as last time → no entry requests at all.
- **Later release / revision** with only changed entries → only those are fetched; the rest stays in the store.
- **Everything else** syncs in full: the first build, an entry added or removed, a changed URL, title or type (links elsewhere may point to it), a schema change in the CMS or in `talored.config.ts`, another token, an older release.

Build warnings of unchanged entries are logged again. `TALORED_FULL_SYNC=1` (or `incremental: false` in the loader options) turns it off.

### Required fields and defaults

Required fields are only enforced by the CMS on save, so old content (written before a field became required) must not break a build:

- `default` values are applied when a value is missing (the CMS does this too).
- Required `text`, `textarea`, `richtext`, `number` and `select` fields are typed non-null. If a value is missing anyway, the loader uses an empty value (`''`, an empty document, `0`, the first option) and logs a warning.
- `date`, `asset`, `link` and `reference` are always `| null` (unless a `date` has a default): there is no sensible empty value.
- `boolean` is never null (`false`), `list` and `blocks` are never null (`[]`).

### Images

Images stay in the CMS until the build: astro:assets downloads the originals from signed URLs, optimises them (WebP/AVIF, responsive sizes) and puts them into `dist/`. The live site never loads images from the CMS.

```astro
---
import { TaloredImage } from '@talored/astro/components';
---
<TaloredImage asset={hero.image} widths={[640, 1280]} sizes="100vw" class="cover" />
```

`<TaloredImage>` uses the alt text from the asset library (override with `alt`) and the focal point as `object-position`, so crops with `object-fit: cover` keep the subject in view. SVGs are rendered as they are. Rich text images are optimised the same way by `<RichText>`.

This needs the CMS host in `image.remotePatterns`: the integration does it.

```js
// astro.config.mjs (written by `talored init`)
import { defineConfig } from 'astro/config';
import talored from '@talored/astro/integration';

export default defineConfig({ integrations: [talored()] });
```

For preview builds (`TALORED_TARGET=preview`, set by the reusable workflow) the integration also sets `base: '/_preview'`, `import.meta.env.TALORED_PREVIEW` (render `<meta name="robots" content="noindex">` with it) and writes `noindex` headers into `dist/` ([deploy docs](docs/deploy.md#preview-builds-_preview)).

### `<RichText>`

```astro
<RichText content={entry.data.content.body} components={{ link: MyLink, heading: MyHeading }} />
```

Default elements for every node and mark of the schema format. Override any by name: node components get `node` and the children as slot, mark components get `mark` and the text as slot.

## Environment

Read from `.env`, `.env.local` and the shell (shell wins):

| Variable | Purpose |
|---|---|
| `TALORED_API_URL` | Base URL of the CMS, e.g. `https://talored.ddev.site` (`/v1` is appended) |
| `TALORED_TOKEN` | Build token: **delivery** (published content) or **preview** (drafts) |
| `TALORED_MANAGEMENT_TOKEN` | Only for `talored schema push` |
| `TALORED_RELEASE` | Build exactly this release (production builds in CI) |
| `TALORED_REVISION` | Build exactly this space revision (preview builds; preview token only) |
| `TALORED_FULL_SYNC` | `1`: always fetch all content (no incremental sync) |
| `TALORED_TARGET` | `preview`: build for `/_preview/` with noindex (`talored()` integration; set by the workflow) |

### Which content a build gets

All collections of one build share one snapshot (one set of API requests), so they always show the same content state:

1. `TALORED_RELEASE` / `TALORED_REVISION` set → exactly that state.
2. Otherwise a **preview token** builds the current revision (drafts), a **delivery token** the current release.
3. Nothing published yet (delivery token) → empty collections and a warning.

### Local CMS on ddev

ddev uses mkcert certificates. Node outside ddev must trust the mkcert CA, otherwise requests fail with a TLS error:

```sh
export NODE_EXTRA_CA_CERTS="$(mkcert -CAROOT)/rootCA.pem"
```

## Development

```sh
npm install
npm run sync:api       # after openapi/v1.yaml changed in the app repo (expects ../talored, or TALORED_REPO=…)
npm run generate:api   # regenerate src/api/types.gen.ts from openapi/v1.yaml (both are committed)
npm run typecheck
npm test
npm run build
```

The test site in [`test-site`](test-site) uses this package as a copied local dependency (`npm install --install-links`), so there is one astro/zod instance, like with a registry install. After changing the package: `npm run build` here, then `npm run install:package` there (npm may otherwise keep an older copy from its cache).
