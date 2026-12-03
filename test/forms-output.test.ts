import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { formsHtaccess, formsPhp, handlerForm, phpLiteral } from '../src/forms/output.js';
import type { FormManifestEntry } from '../src/forms/manifest.js';
import { formManifestEntry, readFormsManifest, writeFormsManifest } from '../src/forms/manifest.js';
import { formsInfo, writeFormHandler } from '../src/integration.js';
import { findCmsUrls } from '../src/leaks.js';
import { space } from './fixtures/api.js';
import { php } from './php/helpers.js';

const entry: FormManifestEntry = {
    id: '01JDFORM',
    title: 'Kontakt',
    locale: 'de',
    content: {
        intro: 'Hallo',
        fields: [{ _key: 'a', type: 'text', label: 'Name', key: 'name', required: true, options: [] }],
        privacy: { label: 'OK', page: { id: '01JDPRIVACY', collection: 'page', url: '/datenschutz' } },
        recipients: [{ _key: 'r', email: ' info@example.com ' }, { _key: 's', email: '' }],
        subject: '',
        submitLabel: 'Senden',
        successMessage: 'Danke!',
    },
};

const dirs: string[] = [];
const tempDir = () => {
    const dir = mkdtempSync(join(tmpdir(), 'talored-output-'));
    dirs.push(dir);

    return dir;
};

afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** Loads a generated PHP file with PHP and returns its value as JSON. */
function loadPhp(file: string): unknown {
    const result = spawnSync('php', ['-r', 'echo json_encode(require $argv[1], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);', file], { encoding: 'utf8' });

    if (result.status !== 0) throw new Error(result.stderr || result.stdout);

    return JSON.parse(result.stdout);
}

describe('handlerForm()', () => {
    it('takes rules, trimmed recipients and texts from the entry', () => {
        expect(handlerForm(entry)).toEqual({
            rules: {
                id: '01JDFORM',
                fields: [
                    { key: 'name', type: 'text', label: 'Name', required: true },
                    { key: 'privacy', type: 'checkbox', label: 'OK', required: true },
                ],
            },
            title: 'Kontakt',
            locale: 'de',
            recipients: ['info@example.com'],
            subject: null,
            successMessage: 'Danke!',
        });
    });
});

describe('phpLiteral()', () => {
    it('writes scalars, lists and maps', () => {
        expect(phpLiteral(null)).toBe('null');
        expect(phpLiteral(true)).toBe('true');
        expect(phpLiteral(42)).toBe('42');
        expect(phpLiteral(1.5)).toBe('1.5');
        expect(phpLiteral([])).toBe('[]');
        expect(phpLiteral({ a: [1] })).toBe("[\n    'a' => [\n        1,\n    ],\n]");
        expect(() => phpLiteral(Number.NaN)).toThrow();
    });

    it("escapes only what single-quoted PHP strings know: \\ and '", () => {
        expect(phpLiteral("it's \\ $x \\'")).toBe("'it\\'s \\\\ $x \\\\\\''");
    });

    it.skipIf(!php)('round-trips hostile strings through PHP', () => {
        const dir = tempDir();
        const file = join(dir, 'data.php');
        const value = {
            "key'); system('id": "value ?> <?php echo 'x'; \\' \\\\' \n\r\t\0 $var {$x} ${y} ä 😀",
            list: ['\\', "'", '?>', '<?php', ''],
            nested: { empty: [], none: null, yes: true, n: 3 },
        };

        writeFileSync(file, `<?php\nreturn ${phpLiteral(value)};\n`);

        expect(loadPhp(file)).toEqual(value);
    });
});

describe('formsPhp()', () => {
    it.skipIf(!php)('is a PHP file returning every form of the build', () => {
        const dir = tempDir();
        const file = join(dir, 'forms.php');
        const other = { ...entry, id: '01JDAAAA', locale: 'en', title: "Contact 'us'" };

        writeFileSync(file, formsPhp([entry, other], { spamProtection: 'altcha', configPath: '/home/site/talored-forms.php' }));

        const data = loadPhp(file) as { version: number; spamProtection: string; configPath: string; forms: Record<string, { title: string; recipients: string[] }> };

        expect(data.version).toBe(1);
        expect(data.spamProtection).toBe('altcha');
        expect(data.configPath).toBe('/home/site/talored-forms.php');
        expect(Object.keys(data.forms)).toEqual(['01JDAAAA', '01JDFORM']);
        expect(data.forms['01JDAAAA']!.title).toBe("Contact 'us'");
        expect(data.forms['01JDFORM']!.recipients).toEqual(['info@example.com']);
    });

    it('starts with <?php and never contains the privacy page or other content', () => {
        const output = formsPhp([entry], { spamProtection: 'honeypot' });

        expect(output.startsWith('<?php\n')).toBe(true);
        expect(output).not.toContain('Hallo');
        expect(output).not.toContain('/datenschutz');
    });
});

describe('formsHtaccess()', () => {
    it('denies forms.php on Apache 2.2 and 2.4', () => {
        const htaccess = formsHtaccess();

        expect(htaccess).toContain('<Files "forms.php">');
        expect(htaccess).toContain('Require all denied');
        expect(htaccess).toContain('Deny from all');
        // Options would cause a 500 on hosts that don't allow overriding it.
        expect(htaccess).not.toMatch(/^Options/m);
    });
});

describe('writeFormHandler()', () => {
    it('writes the handler, the forms and the .htaccess into dist/_forms', () => {
        const root = tempDir();

        writeFormHandler(root, [entry], 'honeypot', null);

        for (const file of ['submit.php', 'challenge.php', 'forms.php', '.htaccess']) {
            expect(existsSync(join(root, '_forms', file))).toBe(true);
        }

        expect(readFileSync(join(root, '_forms', 'submit.php'), 'utf8')).toContain('namespace Talored\\Forms;');
    });

    it('writes nothing without forms', () => {
        const root = tempDir();

        writeFormHandler(root, [], 'honeypot', null);

        expect(existsSync(join(root, '_forms'))).toBe(false);
    });
});

describe('forms manifest', () => {
    it('keeps the forms of the data store per collection', () => {
        const cacheDir = tempDir();

        writeFormsManifest(cacheDir, 'form', [formManifestEntry({ ...entry, extra: 1 })!]);

        expect(readFormsManifest(cacheDir)).toEqual([entry]);
        expect(formManifestEntry({ id: 'x' })).toBeNull();
    });
});

describe('formsInfo()', () => {
    it('reads the space, PHP handler and honeypot when unknown', () => {
        expect(formsInfo(null)).toEqual({ delivery: 'php', spamProtection: 'honeypot', recaptchaSiteKey: null, endpoint: null });
        expect(formsInfo(space({ forms: undefined as never }))).toMatchObject({ delivery: 'php' });
        expect(formsInfo(space({ forms: { delivery: 'cms', spamProtection: 'recaptcha', recaptchaSiteKey: 'site', endpoint: 'https://cms.example.test/v1/forms' } }))).toEqual({
            delivery: 'cms',
            spamProtection: 'recaptcha',
            recaptchaSiteKey: 'site',
            endpoint: 'https://cms.example.test/v1/forms',
        });
    });
});

describe('findCmsUrls() with the form endpoint', () => {
    it('allows links to the form endpoint, nothing else of the CMS', () => {
        const dir = tempDir();

        mkdirSync(join(dir, 'kontakt'));
        writeFileSync(join(dir, 'kontakt', 'index.html'), '<form action="https://cms.example.test/v1/forms/01JD/submit">');
        writeFileSync(join(dir, 'index.html'), '<img src="https://cms.example.test/files/1/a.jpg">');

        expect(findCmsUrls(dir, 'https://cms.example.test', ['https://cms.example.test/v1/forms'])).toEqual(['index.html']);
        expect(findCmsUrls(dir, 'https://cms.example.test')).toEqual(['index.html', 'kontakt/index.html']);
    });
});
