import { MARKER } from '../output.js';
import { formRules, type FormRules } from './rules.js';
import type { FormManifestEntry } from './manifest.js';

/*
 * What the `talored()` integration writes into `dist/_forms/` for the PHP
 * handler (docs/forms.md, delivery `php`): `forms.php` with every form of the
 * build and an `.htaccess` that keeps it from being downloaded.
 */

export type SpamProtection = 'honeypot' | 'altcha' | 'recaptcha';

/** One form as the PHP handler reads it. */
export interface HandlerForm {
    rules: FormRules;
    title: string;
    locale: string;
    recipients: string[];
    subject: string | null;
    successMessage: string;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/** A form entry of the build → what the handler needs (rules, recipients, texts). */
export function handlerForm(entry: FormManifestEntry): HandlerForm {
    const content = entry.content;
    const recipients = (Array.isArray(content.recipients) ? content.recipients : [])
        .map((item) => (isObject(item) && typeof item.email === 'string' ? item.email.trim() : ''))
        .filter((email) => email !== '');

    return {
        rules: formRules(entry.id, content),
        title: entry.title,
        locale: entry.locale,
        recipients,
        subject: typeof content.subject === 'string' && content.subject.trim() !== '' ? content.subject : null,
        successMessage: typeof content.successMessage === 'string' ? content.successMessage : '',
    };
}

/**
 * A PHP literal for JSON-like data. Strings are single-quoted, where PHP only
 * knows the escapes `\\` and `\'`: nothing in a value can end the string or
 * the file (`?>` inside a string literal is just text).
 */
export function phpLiteral(value: unknown, indent = ''): string {
    if (value === null || value === undefined) return 'null';
    if (typeof value === 'boolean') return value ? 'true' : 'false';

    if (typeof value === 'number') {
        if (!Number.isFinite(value)) throw new Error(`Cannot write ${value} as PHP.`);

        return Number.isInteger(value) ? String(value) : JSON.stringify(value);
    }

    if (typeof value === 'string') return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

    const inner = `${indent}    `;

    if (Array.isArray(value)) {
        if (value.length === 0) return '[]';

        return `[\n${value.map((item) => `${inner}${phpLiteral(item, inner)},\n`).join('')}${indent}]`;
    }

    if (isObject(value)) {
        const entries = Object.entries(value).filter(([, item]) => item !== undefined);

        if (entries.length === 0) return '[]';

        return `[\n${entries.map(([key, item]) => `${inner}${phpLiteral(key)} => ${phpLiteral(item, inner)},\n`).join('')}${indent}]`;
    }

    throw new Error(`Cannot write a ${typeof value} as PHP.`);
}

/** `dist/_forms/forms.php`: a PHP file, so it is never served as text where PHP runs. */
export function formsPhp(entries: readonly FormManifestEntry[], options: { spamProtection: SpamProtection; configPath?: string | null }): string {
    const forms: Record<string, HandlerForm> = {};

    for (const entry of [...entries].sort((a, b) => a.id.localeCompare(b.id))) forms[entry.id] = handlerForm(entry);

    const data = { version: 1, spamProtection: options.spamProtection, configPath: options.configPath ?? null, forms };

    return `<?php\n\n// ${MARKER}: the forms of this build for submit.php. Do not edit.\n\nreturn ${phpLiteral(data)};\n`;
}

/** `dist/_forms/.htaccess`: forms.php (recipients) is never downloadable, even if PHP stops running. */
export function formsHtaccess(): string {
    return [
        `# ${MARKER}; changes are overwritten`,
        '<Files "forms.php">',
        '    <IfModule mod_authz_core.c>',
        '        Require all denied',
        '    </IfModule>',
        '    <IfModule !mod_authz_core.c>',
        '        Order allow,deny',
        '        Deny from all',
        '    </IfModule>',
        '</Files>',
        '',
    ].join('\n');
}
