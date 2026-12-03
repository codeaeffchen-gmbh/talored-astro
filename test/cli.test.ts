import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { REUSABLE_WORKFLOW } from '../src/cli/workflow.js';
import { describe, expect, it } from 'vitest';
import { runCli } from '../src/cli/index.js';
import type { Output } from '../src/cli/output.js';
import { mockFetch } from './fixtures/api.js';
import { php } from './php/helpers.js';

function capture(): Output & { text: () => string } {
    const lines: string[] = [];

    return { log: (m) => lines.push(m), error: (m) => lines.push(m), text: () => lines.join('\n') };
}

/** A temp site with the fixture config (imports rewritten to the package source). */
function site(): string {
    const dir = mkdtempSync(join(tmpdir(), 'talored-site-'));
    const source = readFileSync(new URL('./fixtures/config.ts', import.meta.url), 'utf8').replace(
        '../../src/schema/index.js',
        new URL('../src/schema/index.ts', import.meta.url).pathname,
    );

    writeFileSync(join(dir, 'talored.config.ts'), source);
    writeFileSync(join(dir, '.env'), 'TALORED_API_URL=https://cms.test\nTALORED_MANAGEMENT_TOKEN=manage\n');

    return dir;
}

const change = (breaking: boolean) => ({
    kind: breaking ? 'field.removed' : 'field.added',
    target: 'block:hero',
    path: 'subtitle',
    message: breaking ? 'Removing `subtitle` from block `hero` affects 12 entries.' : 'Adding `subtitle` to block `hero`.',
    affectedEntries: breaking ? 12 : 0,
    breaking,
});

function schemaApi(dryRunStatus: string, breaking: boolean) {
    return mockFetch({
        'POST /v1/schema': (_url, body: any) =>
            body.dryRun
                ? { body: { data: { status: dryRunStatus, version: 4, breaking, changes: dryRunStatus === 'unchanged' ? [] : [change(breaking)] } } }
                : breaking && !body.force
                  ? { status: 409, body: { message: 'Breaking changes.', data: { status: 'blocked', version: 4, breaking, changes: [change(true)] } } }
                  : { body: { data: { status: 'applied', version: 5, breaking, changes: [change(breaking)] } } },
    });
}

const env = {};

describe('talored schema print', () => {
    it('prints the schema JSON', async () => {
        const out = capture();

        expect(await runCli(['schema', 'print'], { cwd: site(), env, out })).toBe(0);
        expect(JSON.parse(out.text()).formatVersion).toBe(1);
    });
});

describe('talored schema push', () => {
    it('applies non-breaking changes after a dry run, with the management token', async () => {
        const out = capture();
        const { fetch, calls } = schemaApi('dry-run', false);

        expect(await runCli(['schema', 'push'], { cwd: site(), env, fetch, out })).toBe(0);
        expect(calls.map((call) => call.body as any).map((b) => [b.dryRun ?? false, b.force ?? false])).toEqual([[true, false], [false, false]]);
        expect(calls[0]!.authorization).toBe('Bearer manage');
        expect(calls[0]!.url.href).toBe('https://cms.test/v1/schema');
        expect((calls[0]!.body as any).definition.formatVersion).toBe(1);
        expect(out.text()).toContain('• Adding `subtitle` to block `hero`.');
        expect(out.text()).toContain('Schema version 5 applied.');
    });

    it('stops on breaking changes without --force', async () => {
        const out = capture();
        const { fetch, calls } = schemaApi('dry-run', true);

        expect(await runCli(['schema', 'push'], { cwd: site(), env, fetch, out })).toBe(1);
        expect(calls).toHaveLength(1);
        expect(out.text()).toContain('✗ BREAKING Removing `subtitle` from block `hero` affects 12 entries.');
        expect(out.text()).toContain('--force');
    });

    it('applies breaking changes with --force', async () => {
        const out = capture();
        const { fetch, calls } = schemaApi('dry-run', true);

        expect(await runCli(['schema', 'push', '--force'], { cwd: site(), env, fetch, out })).toBe(0);
        expect((calls[1]!.body as any).force).toBe(true);
    });

    it('only reports with --dry-run, and says when nothing changed', async () => {
        const dry = schemaApi('dry-run', false);
        const out = capture();

        expect(await runCli(['schema', 'push', '--dry-run'], { cwd: site(), env, fetch: dry.fetch, out })).toBe(0);
        expect(dry.calls).toHaveLength(1);

        const same = schemaApi('unchanged', false);
        const out2 = capture();

        expect(await runCli(['schema', 'push'], { cwd: site(), env, fetch: same.fetch, out: out2 })).toBe(0);
        expect(out2.text()).toContain('Schema unchanged (version 4)');
    });

    it('explains missing tokens and server validation errors', async () => {
        const dir = site();
        writeFileSync(join(dir, '.env'), 'TALORED_API_URL=https://cms.test\n');
        const out = capture();

        expect(await runCli(['schema', 'push'], { cwd: dir, env, out })).toBe(1);
        expect(out.text()).toMatch(/TALORED_MANAGEMENT_TOKEN is not set/);

        const { fetch } = mockFetch({
            'POST /v1/schema': () => ({
                status: 422,
                body: { message: 'The definition is invalid.', errors: { 'definition.blocks.0.name': ['Invalid name.'] } },
            }),
        });
        const out2 = capture();

        expect(await runCli(['schema', 'push'], { cwd: site(), env, fetch, out: out2 })).toBe(1);
        expect(out2.text()).toContain('definition.blocks.0.name: Invalid name.');
    });
});

describe('talored forms config', () => {
    it('prints a config template with a fresh ALTCHA key', async () => {
        const first = capture();
        const second = capture();

        expect(await runCli(['forms', 'config'], { cwd: tmpdir(), out: first })).toBe(0);
        await runCli(['forms', 'config'], { cwd: tmpdir(), out: second });

        const key = /'altcha_key' => '([0-9a-f]{64})'/.exec(first.text())?.[1];

        expect(first.text()).toMatch(/^<\?php/);
        expect(first.text()).toContain("'transport' => 'smtp'");
        expect(key).toBeTruthy();
        expect(second.text()).not.toContain(key!);

        if (php) {
            const file = join(mkdtempSync(join(tmpdir(), 'talored-config-')), 'talored-forms.php');

            writeFileSync(file, first.text());
            const result = spawnSync('php', ['-r', '$c = require $argv[1]; echo $c["smtp"]["port"], " ", strlen($c["altcha_key"]);', file], { encoding: 'utf8' });

            expect(result.stdout).toBe('587 64');
        }
    });
});

describe('talored init', () => {
    it('scaffolds a new site without overwriting files', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'talored-init-'));
        writeFileSync(join(dir, '.env.example'), 'SITE=1\n');
        const out = capture();

        expect(await runCli(['init'], { cwd: dir, out })).toBe(0);
        for (const file of ['talored.config.ts', 'src/content.config.ts', 'src/pages/[...slug].astro', 'src/pages/404.astro', 'src/layouts/Layout.astro', 'src/blocks/hero/Hero.astro', 'src/blocks/index.ts']) {
            expect(existsSync(join(dir, file)), file).toBe(true);
        }
        expect(readFileSync(join(dir, '.env.example'), 'utf8')).toMatch(/^SITE=1\n\n# Talored CMS[\s\S]*TALORED_TOKEN=/);
        expect(readFileSync(join(dir, 'astro.config.mjs'), 'utf8')).toContain('integrations: [talored()]');
        expect(readFileSync(join(dir, 'src/pages/[...slug].astro'), 'utf8')).toContain("taloredPaths(await getCollection('page'), undefined, { notFoundPage: true })");
        const layout = readFileSync(join(dir, 'src/layouts/Layout.astro'), 'utf8');
        expect(layout).toContain('<Seo entry={entry.data} config={config} locale={locale} fallback={fallback} />');
        expect(layout).toContain("await getEntry('mainMenu', locale)");
        expect(layout).toContain('languageLinks(entry.data');
        expect(readFileSync(join(dir, 'src/pages/404.astro'), 'utf8')).toContain("entry.data.system === 'notFound'");
        const config = readFileSync(join(dir, 'talored.config.ts'), 'utf8');
        expect(config).toContain("defineMenu({ name: 'mainMenu'");
        expect(config).toContain('defineSiteSettings(');
        expect(config).toContain('contentTypes: [page, form]');
        expect(readFileSync(join(dir, 'src/content-types/form.ts'), 'utf8')).toContain('defineForm(');
        expect(readFileSync(join(dir, 'src/blocks/contact-form/contact-form.schema.ts'), 'utf8')).toContain("f.reference({ label: 'Form', to: [form.name], required: true })");
        expect(readFileSync(join(dir, 'src/blocks/contact-form/ContactForm.astro'), 'utf8')).toContain('<TaloredForm form={entry.data} />');
        expect(readFileSync(join(dir, 'src/blocks/index.ts'), 'utf8')).toContain('contactForm: ContactForm');

        const again = capture();
        await runCli(['init'], { cwd: dir, out: again });
        expect(again.text()).toContain('skipped  src/content.config.ts (exists)');
        expect(again.text()).not.toContain('created');
    });

    it('adds routes for routable content types of an existing config', async () => {
        const dir = site();
        const out = capture();

        await runCli(['init'], { cwd: dir, out });

        expect(existsSync(join(dir, 'src/pages/[...slug].astro'))).toBe(true);
        const route = readFileSync(join(dir, 'src/pages/blog/[slug].astro'), 'utf8');
        expect(route).toContain("taloredPaths(await getCollection('blogPost'), '/blog/[slug]')");
        expect(route).toContain("import Layout from '../../layouts/Layout.astro'");
        // No menu in that config: the layout has no menu navigation.
        expect(readFileSync(join(dir, 'src/layouts/Layout.astro'), 'utf8')).not.toContain('getEntry(');
        expect(out.text()).toContain('skipped  talored.config.ts (exists)');
    });

    it('asks to add the integration to an existing Astro config instead of changing it', async () => {
        const dir = site();
        writeFileSync(join(dir, 'astro.config.mjs'), "export default {};\n");
        const out = capture();

        await runCli(['init'], { cwd: dir, out });

        expect(readFileSync(join(dir, 'astro.config.mjs'), 'utf8')).toBe('export default {};\n');
        expect(out.text()).toContain("import talored from '@talored/astro/integration'");
    });

    it('writes the GitHub workflow the CMS starts', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'talored-init-'));

        expect(await runCli(['init'], { cwd: dir, out: capture() })).toBe(0);

        const workflow = parseYaml(readFileSync(join(dir, '.github/workflows/talored.yml'), 'utf8'));
        expect(Object.keys(workflow.on.workflow_dispatch.inputs)).toEqual(['target', 'content_version', 'build_id']);
        expect(workflow['run-name']).toContain("[talored:{2}]', inputs.target, inputs.content_version, inputs.build_id");
        expect(workflow.jobs.build.uses).toBe(REUSABLE_WORKFLOW);
        expect(workflow.jobs.build.with.content_version).toBe('${{ inputs.content_version }}');
        expect(workflow.jobs.deploy).toBeUndefined();
    });

    it('adds an example deploy job on request', async () => {
        for (const deploy of ['rsync', 'ftp', 'hook']) {
            const dir = mkdtempSync(join(tmpdir(), 'talored-init-'));

            expect(await runCli(['init', `--deploy=${deploy}`], { cwd: dir, out: capture() })).toBe(0);

            const workflow = parseYaml(readFileSync(join(dir, '.github/workflows/talored.yml'), 'utf8'));
            expect(workflow.jobs.deploy.needs, deploy).toBe('build');
        }

        const out = capture();
        expect(await runCli(['init', '--deploy=s3'], { cwd: mkdtempSync(join(tmpdir(), 'talored-init-')), out })).toBe(1);
        expect(out.text()).toContain('Unknown deploy example "s3"');
    });
});

describe('reusable build workflow', () => {
    it('declares what the generated workflow passes, and the job name the CMS looks for', () => {
        const reusable = parseYaml(readFileSync(new URL('../.github/workflows/build.yml', import.meta.url), 'utf8'));
        const call = reusable.on.workflow_call;

        expect(Object.keys(call.inputs)).toEqual(expect.arrayContaining(['target', 'content_version', 'api-url']));
        expect(Object.keys(call.secrets)).toEqual(['TALORED_TOKEN', 'TALORED_PREVIEW_TOKEN', 'TALORED_MANAGEMENT_TOKEN']);
        expect(reusable.jobs.build.name).toBe('Talored build');
    });
});

