import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { ContentTypeDefinition, TaloredConfig } from '../schema/types.js';
import { findConfig, loadConfig } from './config.js';
import type { Output } from './output.js';
import { DEPLOY_EXAMPLES, workflowFile, type DeployExample } from './workflow.js';

const ENV_LINES = [
    '# Talored CMS',
    '# Base URL of the CMS. Local ddev: https://talored.ddev.site (Node outside ddev needs',
    '# NODE_EXTRA_CA_CERTS="$(mkcert -CAROOT)/rootCA.pem" to trust the local certificate).',
    'TALORED_API_URL=https://talored.ddev.site',
    '# Delivery token (published content) or preview token (drafts) for builds.',
    'TALORED_TOKEN=',
    '# Management token, only for `npx talored schema push`.',
    'TALORED_MANAGEMENT_TOKEN=',
    '# Optional: build exactly this release (production) or revision (preview).',
    '# TALORED_RELEASE=',
    '# TALORED_REVISION=',
    '# preview: build for /_preview/ with noindex (set by the build workflow).',
    '# TALORED_TARGET=preview',
];

const ASTRO_CONFIG = `import { defineConfig } from 'astro/config';
import talored from '@talored/astro/integration';

// talored(): images from the CMS are optimised at build time (image.remotePatterns),
// preview builds (TALORED_TARGET=preview) go to /_preview/ with noindex.
export default defineConfig({
    integrations: [talored()],
});
`;

const CONFIG = `import { defineConfig, defineContentType, defineMenu, defineSiteSettings, f } from '@talored/astro/schema';
import contactForm from './src/blocks/contact-form/contact-form.schema';
import hero from './src/blocks/hero/hero.schema';
import form from './src/content-types/form';

export const page = defineContentType({
    name: 'page',
    label: 'Page',
    routable: true,
    // Page tree: URLs include the parent pages (/about/team). Every page also gets
    // SEO fields from the CMS (content.seo).
    tree: true,
    path: '/{slug}',
    fields: {
        body: f.blocks({ label: 'Content', allowed: [hero, contactForm] }),
    },
});

// Menus: editors fill them in the CMS ("Fill from page tree").
export const mainMenu = defineMenu({ name: 'mainMenu', label: 'Main navigation', maxDepth: 2 });

// Name, address, opening hours, social profiles, logo: used for JSON-LD by <Seo>.
export const settings = defineSiteSettings({ businessTypes: [] });

export default defineConfig({
    contentTypes: [page, form],
    globals: [mainMenu, settings],
});
`;

const FORM_TYPE = `import { defineForm } from '@talored/astro/schema';

// Contact forms: clients build them in the CMS from these field types; the build
// writes the PHP handler (/_forms/submit.php) that mails submissions.
export default defineForm({
    fieldTypes: ['text', 'email', 'phone', 'textarea', 'select', 'checkbox', 'radio', 'date', 'number'],
});
`;

const CONTACT_FORM_SCHEMA = `import { defineBlock, f } from '@talored/astro/schema';
import form from '../../content-types/form';

export default defineBlock({
    name: 'contactForm',
    label: 'Contact form',
    fields: {
        heading: f.text({ label: 'Heading' }),
        form: f.reference({ label: 'Form', to: [form.name], required: true }),
    },
});
`;

const CONTACT_FORM_COMPONENT = `---
import { getEntry } from 'astro:content';
import type { InferBlock } from '@talored/astro';
import { TaloredForm } from '@talored/astro/components';
import type contactForm from './contact-form.schema';

type Props = InferBlock<typeof contactForm>;

const { heading, form } = Astro.props;
const entry = form ? await getEntry(form.collection, form.id) : undefined;
---

<section class="contact-form">
    {heading && <h2>{heading}</h2>}
    {entry && <TaloredForm form={entry.data} />}
</section>
`;

const HERO_SCHEMA = `import { defineBlock, f } from '@talored/astro/schema';

export default defineBlock({
    name: 'hero',
    label: 'Hero',
    fields: {
        headline: f.text({ label: 'Headline', required: true, max: 80 }),
        tagline: f.textarea({ label: 'Tagline' }),
        buttonText: f.text({ label: 'Button text' }),
        buttonLink: f.link({ label: 'Button link' }),
    },
});
`;

const HERO_COMPONENT = `---
import type { InferBlock } from '@talored/astro';
import type hero from './hero.schema';

type Props = InferBlock<typeof hero>;

const { headline, tagline, buttonText, buttonLink } = Astro.props;
---

<section class="hero">
    <h1>{headline}</h1>
    {tagline && <p>{tagline}</p>}
    {buttonText && buttonLink?.href && <a href={buttonLink.href}>{buttonText}</a>}
</section>
`;

const BLOCK_MAP = `import ContactForm from './contact-form/ContactForm.astro';
import Hero from './hero/Hero.astro';

/** Block name (schema) → component. Used by <Blocks>. */
export const blocks = {
    hero: Hero,
    contactForm: ContactForm,
};
`;

const CONTENT_CONFIG = `import { taloredCollections } from '@talored/astro/loader';
import config from '../talored.config';

// One collection per content type and per global, loaded from the Talored CMS.
export const collections = taloredCollections(config);
`;

const LAYOUT = (menu: { name: string; maxDepth: number } | null) => `---
/**
 * Generated by \`talored init\`: one layout for all pages. <Seo> renders title,
 * description, canonical, hreflang, Open Graph and JSON-LD from the CMS.
 */
import { getEntry } from 'astro:content';
import { languageLinks } from '@talored/astro';
import { Seo } from '@talored/astro/components';
import { space } from '@talored/astro/space';
import config from '../../talored.config';

interface Props {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    entry: { data: any };
    /** Locale of the page (fallback pages show default-language content). */
    locale?: string;
    fallback?: boolean;
}

const { entry, fallback = false } = Astro.props;
const locale = Astro.props.locale ?? entry.data.locale;
const languages = languageLinks(entry.data, { locale, locales: space.locales, base: import.meta.env.BASE_URL });
${menu ? `const menu = await getEntry('${menu.name}', locale);\n` : ''}---

<html lang={entry.data.locale}>
    <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Seo entry={entry.data} config={config} locale={locale} fallback={fallback} />
    </head>
    <body>
        <header>
${menu ? `            <nav>
                <ul>
                    {menu?.data.content.items.map((item) => (
                        <li>
                            <a href={item.link?.href ?? undefined}>{item.label}</a>${menu.maxDepth > 1 ? `
                            {item.children.length > 0 && (
                                <ul>{item.children.map((child) => <li><a href={child.link?.href ?? undefined}>{child.label}</a></li>)}</ul>
                            )}` : ''}
                        </li>
                    ))}
                </ul>
            </nav>
` : ''}            {languages.length > 1 && (
                <nav aria-label="Language">
                    {languages.map((language) => (
                        <a href={language.href} hreflang={language.locale} aria-current={language.current ? 'page' : undefined}>{language.locale.toUpperCase()}</a>
                    ))}
                </nav>
            )}
        </header>
        <main>
            <slot />
        </main>
    </body>
</html>
`;

const CATCH_ALL = (type: string) => `---
import { getCollection } from 'astro:content';
import { taloredPaths } from '@talored/astro';
import { Blocks } from '@talored/astro/components';
import { blocks } from '../blocks';
import Layout from '../layouts/Layout.astro';

// One page per entry and language; URLs come from the CMS. The 404 pages of other
// languages are pages too (the build turns them into /<locale>/404.html); /404
// is src/pages/404.astro.
export async function getStaticPaths() {
    return taloredPaths(await getCollection('${type}'), undefined, { notFoundPage: true });
}

const { entry, locale, fallback } = Astro.props;
---

<Layout entry={entry} locale={locale} fallback={fallback}>
    <Blocks blocks={entry.data.content.body} components={blocks} />
</Layout>
`;

const NOT_FOUND = (type: string) => `---
/**
 * Generated by \`talored init\`: the 404 page of the default language, edited in
 * the CMS (a system page per language). Other languages get theirs from the
 * catch-all route; the build writes them as /<locale>/404.html.
 */
import { getCollection } from 'astro:content';
import { Blocks } from '@talored/astro/components';
import { space } from '@talored/astro/space';
import { blocks } from '../blocks';
import Layout from '../layouts/Layout.astro';

const pages = await getCollection('${type}', (entry) => entry.data.system === 'notFound');
const entry = pages.find((page) => page.data.locale === space.defaultLocale) ?? pages[0];
---

{
    entry ? (
        <Layout entry={entry}>
            <Blocks blocks={entry.data.content.body} components={blocks} />
        </Layout>
    ) : (
        <html lang="en">
            <head><meta charset="utf-8" /><meta name="robots" content="noindex" /><title>Page not found</title></head>
            <body><h1>Page not found</h1></body>
        </html>
    )
}
`;

const TYPE_ROUTE = (type: string, route: string, layout: string) => `---
import { getCollection } from 'astro:content';
import { taloredPaths } from '@talored/astro';
import Layout from '${layout}';

export async function getStaticPaths() {
    return taloredPaths(await getCollection('${type}'), '${route}');
}

const { entry, locale, fallback } = Astro.props;
// Generated by \`talored init\`: render the fields of "${type}" here.
---

<Layout entry={entry} locale={locale} fallback={fallback}>
    <h1>{entry.data.title}</h1>
    <pre>{JSON.stringify(entry.data.content, null, 2)}</pre>
</Layout>
`;

/** `/blog/{slug}` → `{ file: 'src/pages/blog/[slug].astro', route: '/blog/[slug]' }` */
export function routeFileFor(type: ContentTypeDefinition): { file: string; route: string } | null {
    if (!type.routable || !type.path) return null;

    const route = type.path.replace(/\/+$/, '').replace('{slug}', '[slug]');
    const segments = route.split('/').filter(Boolean);

    if (segments.length <= 1 && segments[0] === '[slug]') return null; // the catch-all's job

    return { file: `src/pages/${segments.join('/')}.astro`, route: `/${segments.join('/')}` };
}

/**
 * `talored init`: scaffolds a site for Talored. Never overwrites a file; existing
 * ones are reported as skipped. Run it again after adding routable content types
 * to get their route files.
 */
export async function init(cwd: string, out: Output, options: { deploy?: string } = {}): Promise<number> {
    if (options.deploy !== undefined && !DEPLOY_EXAMPLES.includes(options.deploy as DeployExample)) {
        out.error(`Unknown deploy example "${options.deploy}". Use one of: ${DEPLOY_EXAMPLES.join(', ')}.`);

        return 1;
    }

    const created: string[] = [];
    const skipped: string[] = [];

    const write = (file: string, content: string) => {
        const path = join(cwd, file);

        if (existsSync(path)) {
            skipped.push(file);

            return;
        }

        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, content);
        created.push(file);
    };

    const fresh = !findConfig(cwd);

    if (fresh) {
        write('talored.config.ts', CONFIG);
        write('src/blocks/hero/hero.schema.ts', HERO_SCHEMA);
        write('src/blocks/hero/Hero.astro', HERO_COMPONENT);
        write('src/content-types/form.ts', FORM_TYPE);
        write('src/blocks/contact-form/contact-form.schema.ts', CONTACT_FORM_SCHEMA);
        write('src/blocks/contact-form/ContactForm.astro', CONTACT_FORM_COMPONENT);
        write('src/blocks/index.ts', BLOCK_MAP);
    } else {
        skipped.push('talored.config.ts');
    }

    write('src/content.config.ts', CONTENT_CONFIG);

    const astroConfig = ['astro.config.mjs', 'astro.config.ts', 'astro.config.mts', 'astro.config.js'].find((file) => existsSync(join(cwd, file)));

    if (astroConfig === undefined) {
        write('astro.config.mjs', ASTRO_CONFIG);
    } else if (!readFileSync(join(cwd, astroConfig), 'utf8').includes('@talored/astro/integration')) {
        out.log(
            `Note: add the Talored integration to ${astroConfig} (images from the CMS, preview builds):\n` +
                "  import talored from '@talored/astro/integration';\n" +
                '  export default defineConfig({ integrations: [talored()] });',
        );
    }
    write('.github/workflows/talored.yml', workflowFile(options.deploy as DeployExample | undefined));

    let config: TaloredConfig;

    if (fresh) {
        // The new config (before `npm install @talored/astro` it can't be loaded yet).
        config = {
            contentTypes: [{ kind: 'contentType', name: 'page', routable: true, tree: true, path: '/{slug}', fields: {} }],
            globals: [{ kind: 'global', name: 'mainMenu', menu: { maxDepth: 2 }, fields: {} }],
        };
    } else {
        try {
            ({ config } = await loadConfig(cwd));
        } catch (error) {
            out.error(`Could not load talored.config.ts to scaffold routes: ${(error as Error).message}`);
            config = { contentTypes: [] };
        }
    }

    if (config.contentTypes.some((type) => type.routable)) {
        const menu = config.globals?.find((global) => global.menu);

        write('src/layouts/Layout.astro', LAYOUT(menu?.menu ? { name: menu.name, maxDepth: menu.menu.maxDepth } : null));
    }

    for (const type of config.contentTypes) {
        if (!type.routable) continue;

        if (type.path === '/{slug}') {
            if (type.name === 'page') {
                write('src/pages/[...slug].astro', CATCH_ALL(type.name));
                write('src/pages/404.astro', NOT_FOUND(type.name));
            } else {
                out.log(`Note: "${type.name}" uses the path /{slug}; render it from a catch-all route yourself.`);
            }

            continue;
        }

        const route = routeFileFor(type);

        if (route) {
            const depth = route.file.split('/').length - 2;
            write(route.file, TYPE_ROUTE(type.name, route.route, `${'../'.repeat(depth)}layouts/Layout.astro`));
        }
    }

    updateEnvExample(cwd, created);

    for (const file of created) out.log(`  created  ${file}`);
    for (const file of skipped) out.log(`  skipped  ${file} (exists)`);

    out.log(
        '\nNext steps:\n' +
            '  1. Fill in TALORED_TOKEN and TALORED_MANAGEMENT_TOKEN in .env (see .env.example).\n' +
            '  2. npx talored schema push\n' +
            '  3. npm run build\n' +
            '  4. For builds on publish: add the variable and secrets listed at the top of\n' +
            '     .github/workflows/talored.yml, install the Talored GitHub App on the repo\n' +
            '     and connect it in the space settings of the CMS.\n' +
            '  5. Forms: create talored-forms.php above the web root of the host\n' +
            '     (npx talored forms config > talored-forms.php, then fill in SMTP).',
    );

    return 0;
}

function updateEnvExample(cwd: string, created: string[]): void {
    const path = join(cwd, '.env.example');

    if (!existsSync(path)) {
        writeFileSync(path, `${ENV_LINES.join('\n')}\n`);
        created.push('.env.example');

        return;
    }

    const current = readFileSync(path, 'utf8');

    if (current.includes('TALORED_API_URL')) return;

    appendFileSync(path, `${current.endsWith('\n') || current === '' ? '' : '\n'}\n${ENV_LINES.join('\n')}\n`);
    created.push('.env.example (Talored lines appended)');
}
