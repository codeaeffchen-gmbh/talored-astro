# @talored/astro

Astro integration for the Talored CMS: schema helpers, a Content Layer loader, `<Blocks>` / `<RichText>` components and the `talored` CLI. Contract with the CMS: the schema format (`docs/schema-format.md` in the Talored app repo) and the [OpenAPI spec](openapi/v1.yaml) (a copy; the app repo holds the source of truth).

## Setup

```sh
npm install @talored/astro
npx talored init          # talored.config.ts (page tree, main menu, site settings), src/content.config.ts,
                          # astro.config.mjs (talored() integration), routes, a layout with <Seo> and a
                          # language switcher, src/pages/404.astro, example block, .github/workflows/talored.yml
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

Field helpers: `f.text`, `f.textarea`, `f.richtext({ marks, nodes })`, `f.number`, `f.boolean`, `f.date`, `f.time` (`HH:MM`), `f.select({ options })`, `f.asset`, `f.link`, `f.group({ fields })`, `f.list({ fields })`, `f.blocks({ allowed })`, `f.reference({ to, multiple })`. Common options: `label`, `help`, `required`, `default`, `renamedFrom`.

Blocks used in `f.blocks({ allowed: [...] })` are pushed automatically. Pass block definitions (not names) to `allowed` to get typed block data.

### SEO fields, menus, site settings

Every **routable** content type has SEO fields: the CMS adds them (`content.seo`: `title`, `description`, `image`, `noindex`, `canonical`), typed and resolved by the loader like your own fields. Don't define a field named `seo` on routable types; `schema push` doesn't send these fields either.

```ts
import { defineContentType, defineMenu, defineSiteSettings, f } from '@talored/astro/schema';

// Blog posts get BlogPosting JSON-LD from <Seo>; `jsonLd` adds your own (never pushed).
export const post = defineContentType({
    name: 'blogPost', routable: true, path: '/blog/{slug}',
    structuredData: 'BlogPosting',            // or 'Article', 'NewsArticle'
    jsonLd: (entry, { url }) => null,         // e.g. a JobPosting for a `job` type
    fields: { date: f.date({ required: true }), body: f.richtext() },
});

// A menu: items with label, link and children down to maxDepth (1–4). Editors fill it in
// the CMS ("Fill from page tree"); `itemFields` adds fields to every item.
export const mainMenu = defineMenu({ name: 'mainMenu', label: 'Main navigation', maxDepth: 2 });

// Structured site settings (name, type, logo, default social image, phone, email, address,
// geo, opening hours, social profiles, price range) for JSON-LD. One per site.
export const settings = defineSiteSettings({ businessTypes: ['Bakery'], fields: { claim: f.text() } });
```

Menu items render like any list; links are resolved (`item.link.href`):

```astro
---
const menu = await getEntry('mainMenu', locale);
---
<ul>{menu?.data.content.items.map((item) => <li><a href={item.link?.href}>{item.label}</a></li>)}</ul>
```

## CLI

```sh
npx talored schema print              # the JSON sent to the CMS
npx talored schema push --dry-run     # report only
npx talored schema push               # dry run, then apply non-breaking changes
npx talored schema push --force       # also apply breaking changes
npx talored forms config              # talored-forms.php template for the PHP form handler (fresh ALTCHA key)
```

Every push is checked as a dry run first. Each change is printed with the number of affected entries; breaking ones (data would become orphaned or invalid, never deleted) are marked and need `--force`.

## Forms

Clients build contact forms in the CMS; the repo decides which field types they may use and how forms look ([docs/forms.md](docs/forms.md)):

```ts
// src/content-types/form.ts
import { defineForm } from '@talored/astro/schema';

export default defineForm(); // all nine field types; or defineForm({ fieldTypes: ['text', 'email', 'textarea'] })
```

```ts
// src/blocks/contact-form/contact-form.schema.ts: place forms on pages with a block
import { defineBlock, f } from '@talored/astro/schema';
import form from '../../content-types/form';

export default defineBlock({
    name: 'contactForm',
    fields: { form: f.reference({ label: 'Form', to: [form.name], required: true }) },
});
```

```astro
---
// ContactForm.astro
import { getEntry } from 'astro:content';
import { TaloredForm } from '@talored/astro/components';

const entry = Astro.props.form ? await getEntry(Astro.props.form.collection, Astro.props.form.id) : undefined;
---
{entry && <TaloredForm form={entry.data} />}
```

`<TaloredForm>` renders the fields, a honeypot, the privacy checkbox (linked to the privacy page) and ALTCHA or reCAPTCHA, validates in the browser with the same rules as the server (`formRules()`, `validateSubmission()`) and sends with `fetch`. By default the build writes a small PHP handler to `/_forms/submit.php` that mails submissions through the site's own SMTP server and stores nothing; it needs a `talored-forms.php` above the web root (`npx talored forms config`). Hosts without PHP use the CMS form endpoint (*Space settings → Forms* in the CMS).

## Loading content

```ts
// src/content.config.ts
import { taloredCollections } from '@talored/astro/loader';
import config from '../talored.config';

export const collections = taloredCollections(config);
```

One collection per content type (entry ID as ID) and per global (locale as ID). `entry.data` has `id`, `type`, `locale`, `title`, `slug`, `parent` (page trees), `url` (computed by the CMS), `content` (your fields, typed; plus `seo` on routable types), `system` (`'notFound'` for the 404 pages), `translations` (the other languages of the entry: `{ locale, id, url }`), `fallbacks` (see *Languages*), `version`, `schemaVersion`, `updatedAt`. Globals have `fallback: true` when they stand in for a missing language.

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

### Languages

One entry per language (concept 5.3); URLs come from the CMS: no prefix for the default language, `/en/…` for the others. `taloredPaths()` makes one page per entry and language:

```astro
---
// src/pages/[...slug].astro
import { getCollection } from 'astro:content';
import { taloredPaths } from '@talored/astro';

export async function getStaticPaths() {
    // notFoundPage: /404 is src/pages/404.astro (see Build output)
    return taloredPaths(await getCollection('page'), undefined, { notFoundPage: true });
}

const { entry, locale, fallback } = Astro.props;
---
```

For a route like `/blog/[slug]`: `taloredPaths(posts, '/blog/[slug]')`.

- **Missing translations:** by default a page simply doesn't exist in that language (404). With *fall back to the default language* in the space settings, the default-language entry lists the missing languages in `entry.data.fallbacks`, and `taloredPaths()` renders it there too (`fallback: true`, `locale` = the requested language; `<Seo>` points the canonical at the original). Globals missing in a language then come from the default language.
- **Language switcher:** `languageLinks(entry.data, { locale, locales: space.locales, base: import.meta.env.BASE_URL })` lists only the languages the page exists in (`{ locale, href, current, fallback }`).
- **`hreflang`:** `<Seo>` adds the alternates (incl. `x-default`); `hreflangLinks()` returns them for your own use.
- **The space:** `import { space } from '@talored/astro/space'` gives `defaultLocale`, `locales`, `siteUrl`, `missingTranslations`, `hosting` and `preview` (read by the `talored()` integration when Astro starts).

### `<Seo>`

```astro
---
// src/layouts/Layout.astro
import { Seo } from '@talored/astro/components';
import config from '../../talored.config';
const { entry, locale, fallback } = Astro.props;
---
<html lang={entry.data.locale}>
    <head>
        <meta charset="utf-8" />
        <Seo entry={entry.data} config={config} locale={locale} fallback={fallback} />
    </head>
```

It renders `<title>` (`content.seo.title`, else `"<title> · <site name>"`; change with `titleTemplate`), the description, canonical (`content.seo.canonical`, else the page), `robots` (`noindex` from the CMS, 404 pages, always for previews), `hreflang` alternates, Open Graph and Twitter tags (image: `content.seo.image`, else the site settings' default image, optimised by astro:assets) and JSON-LD:

| JSON-LD | When |
|---|---|
| `Organization` / `LocalBusiness` (or the subtype picked in the CMS) | homepage, from the site settings (address, geo, opening hours, social profiles, logo, …) |
| `WebSite` | homepage |
| `BreadcrumbList` | pages with parents (page trees) |
| `BlogPosting` / `Article` / `NewsArticle` | content types with `structuredData` |
| your own | `jsonLd` of the content type, or the `jsonLd` prop |

Absolute URLs use the site URL from the space settings of the CMS (or Astro's `site`; the integration sets `site` from the CMS when it is empty).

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

`<TaloredImage>` uses the alt text from the asset library (override with `alt`) and the focal point as `object-position`, so crops with `object-fit: cover` keep the subject in view. Rich text images are optimised the same way by `<RichText>`.

Files astro:assets doesn't optimise (SVGs, images without dimensions, PDFs) are **downloaded at build time** into `dist/_talored/<name>.<content hash>.<ext>`: `<TaloredImage>`, `<RichText>` and `<Seo>` do it themselves; for your own links use `localAsset()`:

```astro
---
import { localAsset } from '@talored/astro/files';
---
<a href={await localAsset(entry.data.content.brochure)}>Download</a>
```

Never render `asset.url` directly: it is a signed file URL of the CMS. The build warns about every file in `dist/` that mentions the CMS host (`findCmsUrls()` from `@talored/astro/integration` does the same check for tests).

This needs the CMS host in `image.remotePatterns`: the integration does it.

```js
// astro.config.mjs (written by `talored init`)
import { defineConfig } from 'astro/config';
import talored from '@talored/astro/integration';

export default defineConfig({ integrations: [talored()] });
```

### Build output

When the build is done, the integration writes (never replacing your own files; its own files and blocks are marked *Generated by @talored/astro*):

- **404 pages per language:** the CMS keeps a 404 page per language (`system: 'notFound'`, editable, can't be deleted). They are built like other pages and moved to `/404.html`, `/en/404.html`. `npx talored init` scaffolds `src/pages/404.astro` for the default language (so `astro dev` shows it too).
- **Redirects** of the build's content state (`GET /v1/redirects`: manual ones and the 301s the CMS adds when a published page's URL changes), depending on the space's *hosting* setting (or `talored({ hosting })`):
  - `apache` (default): rules in `.htaccess` (mod_rewrite, query string sources included), plus `ErrorDocument 404` in `/.htaccess` and in each language folder (`/en/.htaccess` → `/en/404.html`).
  - `netlify`: `_redirects` (Netlify, Cloudflare Pages) with a 404 rule per language folder.
  - `other`: only the redirect pages below; configure 404 pages on the server (nginx: `error_page 404 /404.html;`, see the deploy docs).
  - Always: a redirect page (meta refresh, `noindex`) per redirect as a fallback for hosts that support neither. Sources that are pages of the site are skipped.
  - Prefix wildcards (`/kategorie/*`) are written after the exact redirects, longest prefix first, and never redirect existing pages or files; they get no redirect page.
- **Form handler** (forms with delivery `php`, the default): `/_forms/submit.php`, `/_forms/challenge.php`, `/_forms/forms.php` (rules and recipients of every form of the build) and `/_forms/.htaccess` (denies `forms.php`). `talored({ forms: { configPath } })` tells the handler where its config is; `talored({ forms: false })` writes nothing. See [docs/forms.md](docs/forms.md).
- **`sitemap.xml`** with `hreflang` alternates (production builds; no `noindex` pages, no 404 pages, no pages with another canonical URL) and **`robots.txt`** pointing to it. Preview builds get `Disallow: /` instead. Turn either off with `talored({ sitemap: false, robots: false })`.

For preview builds (`TALORED_TARGET=preview`, set by the reusable workflow) the integration also sets `base: '/_preview'`, `import.meta.env.TALORED_PREVIEW` (render `<meta name="robots" content="noindex">` with it) and writes `noindex` headers into `dist/` ([deploy docs](docs/deploy.md#preview-builds-_preview)).

### `<RichText>`

```astro
<RichText content={entry.data.content.body} components={{ link: MyLink, heading: MyHeading }} />
```

Default elements for every node and mark of the schema format. Override any by name: node components get `node` and the children as slot, mark components get `mark` and the text as slot.

## Click-to-select in the CMS preview

The CMS shows the preview build next to its form editor; a click on a block there opens it in the form (phase 2, `docs/preview.md` in the app repo). Preview builds get it without any change: `<Blocks>` writes an HTML comment before and after each block (no wrapper elements, the layout stays as live), and `talored()` adds a small script that only answers the CMS the site was built for (the build contains a SHA-256 hash of its origin, not the address). Production builds get neither.

To make single fields clickable, mark the element that shows them (names relative to the block):

```astro
---
import { editable } from '@talored/astro/preview';
---
<h1 {...editable('headline')}>{headline}</h1>
```

`talored({ editorOrigin: 'https://app.example.com' })` sets the CMS origin explicitly (default: `TALORED_EDITOR_URL`, else the API URL's origin); `editorOrigin: false` leaves the script out.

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
| `TALORED_EDITOR_URL` | Origin of the CMS editor for click-to-select, if it differs from `TALORED_API_URL` |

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
