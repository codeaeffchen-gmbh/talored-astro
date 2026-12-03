import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createHttpServer, type Server as HttpServer } from 'node:http';
import { createServer, type AddressInfo, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { formsPhp, type SpamProtection } from '../src/forms/output.js';
import type { FormManifestEntry } from '../src/forms/manifest.js';
import { php, phpCall } from './php/helpers.js';

/*
 * The PHP handler as it runs on a host: `php -S` serves a dist folder with
 * dist/_forms/{submit.php, challenge.php, forms.php}; the config file is above
 * the web root; a fake SMTP server records what the handler sends.
 */

const FORM = '01JDFORMCONTACT00000000000';
const source = fileURLToPath(new URL('../php/', import.meta.url));

const form: FormManifestEntry = {
    id: FORM,
    title: 'Kontakt',
    locale: 'de',
    content: {
        fields: [
            { _key: 'a', type: 'text', label: 'Name', key: 'name', required: true, options: [] },
            { _key: 'b', type: 'email', label: 'E-Mail', key: 'eMail', required: true, options: [] },
            { _key: 'c', type: 'textarea', label: 'Nachricht', key: 'nachricht', required: true, options: [] },
            { _key: 'd', type: 'checkbox', label: 'Newsletter', key: 'newsletter', required: false, options: [] },
        ],
        privacy: { label: 'Ich stimme zu.', page: null },
        recipients: [{ _key: 'r1', email: 'info@example.com' }, { _key: 'r2', email: 'team@example.com' }],
        subject: 'Anfrage über die Website',
        submitLabel: 'Senden',
        successMessage: 'Danke!',
    },
};

interface Mail {
    commands: string[];
    data: string;
}

/** A fake SMTP server: accepts everything, rejects recipients containing "reject". */
function smtpServer(mails: Mail[]): Server {
    return createServer((socket) => {
        const mail: Mail = { commands: [], data: '' };
        let buffer = '';
        let inData = false;

        // The handler closes the connection right after QUIT.
        socket.on('error', () => {});
        socket.write('220 fake ESMTP\r\n');
        socket.on('data', (chunk) => {
            buffer += chunk.toString('utf8');

            let index: number;

            while ((index = buffer.indexOf('\r\n')) !== -1) {
                const line = buffer.slice(0, index);
                buffer = buffer.slice(index + 2);

                if (inData) {
                    if (line === '.') {
                        inData = false;
                        mails.push(mail);
                        socket.write('250 queued\r\n');
                    } else {
                        mail.data += `${line}\r\n`;
                    }

                    continue;
                }

                mail.commands.push(line);

                if (line.startsWith('EHLO')) socket.write('250-fake\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME\r\n');
                else if (line.startsWith('AUTH PLAIN')) socket.write('235 ok\r\n');
                else if (line.startsWith('RCPT') && line.includes('reject')) socket.write('550 no such user\r\n');
                else if (line === 'DATA') {
                    inData = true;
                    socket.write('354 go ahead\r\n');
                } else if (line === 'QUIT') socket.end('221 bye\r\n');
                else socket.write('250 ok\r\n');
            }
        });
    });
}

const listen = (server: Server | HttpServer) =>
    new Promise<number>((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)));

const freePort = async () => {
    const server = createServer();
    const port = await listen(server);

    await new Promise((resolve) => server.close(resolve));

    return port;
};

/** Decoded parts of a mail the handler sent. */
function parse(mail: Mail) {
    const [head = '', body = ''] = mail.data.split('\r\n\r\n');
    const headers = Object.fromEntries(
        head
            .replace(/\r\n /g, ' ')
            .split('\r\n')
            .map((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 2)]),
    );

    return { headers, text: Buffer.from(body.replace(/\r\n/g, ''), 'base64').toString('utf8') };
}

const decodeWords = (value: string) =>
    // RFC 2047: whitespace between two encoded words is not part of the text.
    value.replace(/=\?UTF-8\?B\?([^?]*)\?=(?:\s+(?==\?UTF-8\?))?/g, (_, data: string) => Buffer.from(data, 'base64').toString('utf8')).trim();

describe.skipIf(!php)('PHP handler over HTTP', () => {
    let root: string;
    let docroot: string;
    let base: string;
    let server: ChildProcess;
    let smtp: Server;
    let google: HttpServer;
    let googlePort: number;
    const mails: Mail[] = [];

    const writeForms = (spamProtection: SpamProtection, configPath: string | null = null) =>
        writeFileSync(join(docroot, '_forms', 'forms.php'), formsPhp([form], { spamProtection, configPath }));

    const valid = { _form: FORM, _hp: '', _t: '5000', _redirect: '/kontakt', name: 'Anna', eMail: 'anna@example.com', nachricht: 'Hallo\r\nWelt', newsletter: '1', privacy: '1' };

    const post = (fields: Record<string, string>, options: { json?: boolean; body?: string } = {}) =>
        fetch(`${base}/_forms/submit.php`, {
            method: 'POST',
            redirect: 'manual',
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                ...(options.json === false ? { Accept: 'text/html' } : { Accept: 'application/json' }),
            },
            body: options.body ?? new URLSearchParams(fields).toString(),
        });

    beforeAll(async () => {
        root = mkdtempSync(join(tmpdir(), 'talored-forms-'));
        docroot = join(root, 'public');
        mkdirSync(join(docroot, '_forms'), { recursive: true });
        copyFileSync(join(source, 'submit.php'), join(docroot, '_forms', 'submit.php'));
        copyFileSync(join(source, 'challenge.php'), join(docroot, '_forms', 'challenge.php'));

        smtp = smtpServer(mails);
        const smtpPort = await listen(smtp);

        google = createHttpServer((request, response) => {
            let body = '';
            request.on('data', (chunk) => (body += chunk));
            request.on('end', () => {
                const params = new URLSearchParams(body);
                const good = params.get('secret') === 'recaptcha-secret' && params.get('response') === 'good-token';

                response.setHeader('Content-Type', 'application/json');
                response.end(JSON.stringify({ success: good, score: good ? 0.9 : 0.1, action: 'submit' }));
            });
        });
        googlePort = await listen(google);

        writeFileSync(
            join(root, 'talored-forms.php'),
            `<?php return [
                'transport' => 'smtp',
                'smtp' => ['host' => '127.0.0.1', 'port' => ${smtpPort}, 'encryption' => 'none', 'username' => 'user', 'password' => 'secret'],
                'from' => ['email' => 'website@example.com', 'name' => 'Bäckerei Website'],
                'altcha_key' => 'altcha-test-key',
                'recaptcha_secret' => 'recaptcha-secret',
                'recaptcha_verify_url' => 'http://127.0.0.1:${googlePort}/verify',
            ];`,
        );
        writeForms('honeypot');

        const port = await freePort();
        base = `http://127.0.0.1:${port}`;
        server = spawn('php', ['-S', `127.0.0.1:${port}`, '-t', docroot], { stdio: 'ignore', env: { ...process.env, TALORED_FORMS_CONFIG: '' } });

        for (let attempt = 0; attempt < 50; attempt++) {
            try {
                await fetch(`${base}/`);
                break;
            } catch {
                await new Promise((resolve) => setTimeout(resolve, 100));
            }
        }
    });

    afterAll(async () => {
        server?.kill();
        await new Promise((resolve) => smtp?.close(resolve));
        await new Promise((resolve) => google?.close(resolve));
        rmSync(root, { recursive: true, force: true });
    });

    beforeEach(() => {
        mails.length = 0;
        writeForms('honeypot');
    });

    it('mails a valid submission to the recipients and answers with the success message', async () => {
        const response = await post(valid);

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ ok: true, message: 'Danke!' });
        expect(mails).toHaveLength(1);

        const mail = mails[0]!;
        const { headers, text } = parse(mail);

        expect(mail.commands).toContain(`AUTH PLAIN ${Buffer.from('\0user\0secret').toString('base64')}`);
        expect(mail.commands).toContain('MAIL FROM:<website@example.com>');
        expect(mail.commands.filter((line) => line.startsWith('RCPT'))).toEqual(['RCPT TO:<info@example.com>', 'RCPT TO:<team@example.com>']);
        expect(headers.To).toBe('info@example.com, team@example.com');
        expect(decodeWords(headers.Subject!)).toBe('Anfrage über die Website');
        expect(decodeWords(headers.From!)).toBe('Bäckerei Website <website@example.com>');
        expect(headers['Reply-To']).toBe('anna@example.com');
        expect(headers['Content-Type']).toBe('text/plain; charset=UTF-8');
        expect(headers['Message-ID']).toMatch(/^<[0-9a-f]{32}@example\.com>$/);
        expect(headers.Date).toBeTruthy();
        expect(text).toContain('Kontakt\r\n');
        expect(text).toContain('Name: Anna\r\n');
        expect(text).toContain('Nachricht:\r\nHallo\r\nWelt\r\n');
        expect(text).toContain('Newsletter: Ja\r\n');
        expect(text).toContain('Ich stimme zu.: Ja\r\n');
        expect(text).toContain(`127.0.0.1:${new URL(base).port}/kontakt`);
    });

    it('answers field errors with 422 and sends nothing', async () => {
        const response = await post({ ...valid, name: '', eMail: 'kein-mail', privacy: '' });

        expect(response.status).toBe(422);
        expect(await response.json()).toEqual({ ok: false, errors: { name: 'required', eMail: 'invalid', privacy: 'required' } });
        expect(mails).toHaveLength(0);
    });

    it('rejects spam: filled honeypot, missing or too short time', async () => {
        for (const fields of [{ ...valid, _hp: 'http://spam.example' }, { ...valid, _t: '' }, { ...valid, _t: '1200' }, { ...valid, _t: 'abc' }]) {
            const response = await post(fields);

            expect(response.status).toBe(422);
            expect(await response.json()).toEqual({ ok: false, errors: { _form: 'spam' } });
        }

        const { _t: _, ...withoutTime } = valid;
        expect((await post(withoutTime)).status).toBe(422);
        expect(mails).toHaveLength(0);
    });

    it('a simple bot posting only the fields is rejected', async () => {
        const response = await post({ _form: FORM, name: 'Bot', eMail: 'bot@example.com', nachricht: 'Buy now', privacy: '1' });

        expect(await response.json()).toEqual({ ok: false, errors: { _form: 'spam' } });
    });

    it('rejects line breaks in single-line fields (header injection)', async () => {
        const response = await post({ ...valid, name: 'Anna\r\nBcc: victim@example.com', eMail: 'anna@example.com\r\nBcc: victim@example.com' });

        expect(await response.json()).toEqual({ ok: false, errors: { name: 'invalid', eMail: 'invalid' } });
        expect(mails).toHaveLength(0);
    });

    it('sends without Reply-To when the address is not a plain one', async () => {
        const response = await post({ ...valid, eMail: 'a,"evil"<x>@example.com' });

        expect(response.status).toBe(200);
        expect(parse(mails[0]!).headers['Reply-To']).toBeUndefined();
        expect(parse(mails[0]!).text).toContain('E-Mail: a,"evil"<x>@example.com');
    });

    it('treats invalid UTF-8 as invalid', async () => {
        const body = `${new URLSearchParams({ ...valid, name: 'x' }).toString().replace('name=x', 'name=%FF%FE')}`;
        const response = await post({}, { body });

        expect(await response.json()).toEqual({ ok: false, errors: { name: 'invalid' } });
    });

    it('rejects arrays', async () => {
        const body = `${new URLSearchParams(valid).toString().replace('name=Anna', 'name[]=Anna')}`;

        expect(await (await post({}, { body })).json()).toEqual({ ok: false, errors: { name: 'invalid' } });
    });

    it('answers unknown forms and GET requests with 404', async () => {
        const unknown = await post({ ...valid, _form: 'nope' });

        expect(unknown.status).toBe(404);
        expect(await unknown.json()).toEqual({ ok: false, errors: { _form: 'notFound' } });

        const get = await fetch(`${base}/_forms/submit.php`, { headers: { Accept: 'application/json' } });

        expect(get.status).toBe(404);
    });

    it('refuses bodies over 64 KB', async () => {
        const response = await post({ ...valid, nachricht: 'x'.repeat(70_000) });

        expect(response.status).toBe(413);
        expect(await response.json()).toEqual({ ok: false, errors: { _form: 'tooLarge' } });
    });

    it('redirects browsers without JavaScript back to the page', async () => {
        const sent = await post(valid, { json: false });

        expect(sent.status).toBe(303);
        expect(sent.headers.get('location')).toBe(`/kontakt?talored-form=sent#talored-form-${FORM}`);

        const error = await post({ ...valid, name: '', _redirect: '/kontakt?x=1#form' }, { json: false });

        expect(error.headers.get('location')).toBe(`/kontakt?x=1&talored-form=error#talored-form-${FORM}`);

        for (const target of ['//evil.example/', 'https://evil.example/', '/\\evil.example', 'kontakt']) {
            const response = await post({ ...valid, _redirect: target }, { json: false });

            expect(response.headers.get('location')).toBe(`/?talored-form=sent#talored-form-${FORM}`);
        }
    });

    it('answers 500 when the SMTP server refuses the mail', async () => {
        writeFileSync(
            join(docroot, '_forms', 'forms.php'),
            formsPhp([{ ...form, content: { ...form.content, recipients: [{ email: 'reject@example.com' }] } }], { spamProtection: 'honeypot' }),
        );

        const response = await post(valid);

        expect(response.status).toBe(500);
        expect(await response.json()).toEqual({ ok: false, errors: { _form: 'server' } });
    });

    it('refuses a config file inside the document root', async () => {
        const inside = join(docroot, 'talored-forms.php');

        writeFileSync(inside, '<?php return [];');
        writeForms('honeypot', inside);

        try {
            const response = await post(valid);

            expect(response.status).toBe(500);
            expect(mails).toHaveLength(0);
        } finally {
            rmSync(inside);
        }
    });

    describe('ALTCHA', () => {
        type Challenge = { algorithm: string; challenge: string; maxnumber: number; salt: string; signature: string };
        const getChallenge = async () => (await (await fetch(`${base}/_forms/challenge.php`)).json()) as Challenge;
        const solve = (challenge: Challenge) => {
            for (let number = 0; number <= challenge.maxnumber; number++) {
                if (createHash('sha256').update(`${challenge.salt}${number}`).digest('hex') === challenge.challenge) {
                    return Buffer.from(JSON.stringify({ ...challenge, number, took: 10 })).toString('base64');
                }
            }

            throw new Error('unsolvable');
        };

        it('issues challenges only with spam protection "altcha"', async () => {
            expect((await fetch(`${base}/_forms/challenge.php`)).status).toBe(404);
        });

        it('accepts a solved challenge once', async () => {
            writeForms('altcha');

            const response = await fetch(`${base}/_forms/challenge.php`);
            const challenge = (await response.json()) as Challenge;

            expect(response.headers.get('cache-control')).toBe('no-store');
            expect(challenge).toMatchObject({ algorithm: 'SHA-256', maxnumber: 100000 });
            expect(challenge.salt).toMatch(/^[0-9a-f]{32}\?expires=\d+$/);

            const altcha = solve(challenge);

            expect(await (await post({ ...valid })).json()).toEqual({ ok: false, errors: { _form: 'captcha' } });
            expect((await post({ ...valid, altcha })).status).toBe(200);
            expect(await (await post({ ...valid, altcha })).json()).toEqual({ ok: false, errors: { _form: 'captcha' } });
            expect(mails).toHaveLength(1);
        });

        it('does not use up the challenge when fields are invalid', async () => {
            writeForms('altcha');

            const altcha = solve(await getChallenge());

            expect((await post({ ...valid, name: '', altcha })).status).toBe(422);
            expect((await post({ ...valid, altcha })).status).toBe(200);
        });

        it('rejects a wrong signature, a wrong number and expired challenges', async () => {
            writeForms('altcha');

            const challenge = await getChallenge();
            const forged = solve({ ...challenge, signature: 'f'.repeat(64) });
            const payload = JSON.parse(Buffer.from(solve(challenge), 'base64').toString());
            const wrongNumber = Buffer.from(JSON.stringify({ ...payload, number: payload.number + 1 })).toString('base64');
            const [expired] = phpCall<Challenge>([{ call: 'altcha_challenge', args: ['altcha-test-key', Math.floor(Date.now() / 1000) - 3600] }]);

            for (const altcha of [forged, wrongNumber, solve(expired!.result!), 'not base64 !', '']) {
                expect(await (await post({ ...valid, altcha })).json()).toEqual({ ok: false, errors: { _form: 'captcha' } });
            }

            expect(mails).toHaveLength(0);
        });
    });

    describe('reCAPTCHA', () => {
        it('verifies a token with Google and falls back to honeypot + time without one', async () => {
            writeForms('recaptcha');

            expect((await post({ ...valid, 'g-recaptcha-response': 'good-token' })).status).toBe(200);
            expect(await (await post({ ...valid, 'g-recaptcha-response': 'bad-token' })).json()).toEqual({ ok: false, errors: { _form: 'captcha' } });
            expect((await post(valid)).status).toBe(200);
            expect(await (await post({ ...valid, _t: '10' })).json()).toEqual({ ok: false, errors: { _form: 'spam' } });
            expect(mails).toHaveLength(2);
        });
    });
});

describe.skipIf(!php)('PHP handler functions', () => {
    it('finds the config above the document root and refuses one inside it', () => {
        const root = mkdtempSync(join(tmpdir(), 'talored-config-'));
        const docroot = join(root, 'public');
        const here = join(docroot, '_preview', '_forms');

        mkdirSync(here, { recursive: true });

        try {
            const [missing] = phpCall([{ call: 'find_config', args: [null, docroot, here] }]);

            expect(missing!.ok).toBe(false);
            expect(missing!.error).toMatch(/No talored-forms.php found/);

            writeFileSync(join(docroot, 'talored-forms.php'), '<?php return [];');
            const [inside] = phpCall([{ call: 'find_config', args: [null, docroot, here] }]);

            expect(inside!.error).toMatch(/inside the document root/);

            rmSync(join(docroot, 'talored-forms.php'));
            writeFileSync(join(root, 'talored-forms.php'), '<?php return [];');
            const [found] = phpCall<string>([{ call: 'find_config', args: [null, docroot, here] }]);

            expect(found!.result).toMatch(/talored-forms\.php$/);
            expect(found!.result).not.toContain('/public/');

            const custom = join(root, 'secret', 'forms-config.php');
            mkdirSync(join(root, 'secret'));
            writeFileSync(custom, '<?php return [];');
            const [configured] = phpCall<string>([{ call: 'find_config', args: [custom, docroot, here] }]);
            const [fromEnv] = phpCall<string>([{ call: 'find_config', args: [null, docroot, here] }], { TALORED_FORMS_CONFIG: custom });

            expect(configured!.result).toMatch(/secret\/forms-config\.php$/);
            expect(fromEnv!.result).toMatch(/secret\/forms-config\.php$/);
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });

    it('encodes long non-ASCII subjects in words of at most 75 characters', () => {
        const [encoded] = phpCall<string>([{ call: 'encode_header', args: ['Ä'.repeat(100) + '\r\nBcc: x@example.com'] }]);
        const words = encoded!.result!.split('\r\n ');

        expect(words.length).toBeGreaterThan(1);
        for (const word of words) expect(word.length).toBeLessThanOrEqual(75);
        expect(decodeWords(words.join(' '))).toBe(`${'Ä'.repeat(100)} Bcc: x@example.com`);
    });
});
