import { describe, expect, expectTypeOf, it } from 'vitest';
import { defineForm } from '../src/schema/index.js';
import type { InferEntry } from '../src/index.js';
import { fieldMessage, formMessages, formView, submissionInput, type FormSettings, type TaloredFormData } from '../src/forms/view.js';

const form: TaloredFormData = {
    id: '01JDFORM',
    title: 'Kontakt',
    locale: 'de',
    content: {
        fields: [
            { _key: 'a', type: 'text', label: 'Name', key: 'name', placeholder: 'Ihr Name', help: null, required: true, options: [] },
            { _key: 'b', type: 'select', label: 'Thema', key: 'thema', placeholder: null, help: 'Worum geht es?', required: false, options: [{ label: 'Angebot' }] },
        ],
        privacy: { label: 'Ich stimme zu.', page: { url: '/datenschutz' } },
        submitLabel: 'Absenden',
        successMessage: 'Danke!',
    },
};

const php: FormSettings = { delivery: 'php', spamProtection: 'honeypot', recaptchaSiteKey: null, endpoint: 'https://cms.example.test/v1/forms' };

describe('formView()', () => {
    it('posts to the PHP handler under the site base', () => {
        const view = formView(form, { base: '/_preview/', settings: php, preview: true });

        expect(view.action).toBe('/_preview/_forms/submit.php');
        expect(view.disabled).toBe(false);
        expect(view.notice).toBeNull();
        expect(view.elementId).toBe('talored-form-01JDFORM');
        expect(view.submitLabel).toBe('Absenden');
        expect(view.fields.map((field) => field.key)).toEqual(['name', 'thema']);
        expect(view.fields[0]).toMatchObject({ placeholder: 'Ihr Name', help: null, describedBy: 'talored-form-01JDFORM-name-error' });
        expect(view.fields[1]).toMatchObject({ options: ['Angebot'], helpId: 'talored-form-01JDFORM-thema-help', describedBy: 'talored-form-01JDFORM-thema-help talored-form-01JDFORM-thema-error' });
        expect(view.privacy).toMatchObject({ key: 'privacy', type: 'checkbox', required: true, label: 'Ich stimme zu.', privacyUrl: '/datenschutz' });
        expect(view.rules.fields.at(-1)?.key).toBe('privacy');
        expect(view.messages.required).toBe('Bitte füllen Sie dieses Feld aus.');
    });

    it('posts to the CMS endpoint, but not from previews', () => {
        const cms = { ...php, delivery: 'cms' as const, spamProtection: 'altcha' as const };
        const live = formView(form, { base: '/', settings: cms, preview: false });
        const preview = formView(form, { base: '/_preview/', settings: cms, preview: true });

        expect(live.action).toBe('https://cms.example.test/v1/forms/01JDFORM/submit');
        expect(live.challengeUrl).toBe('https://cms.example.test/v1/forms/01JDFORM/challenge');
        expect(live.disabled).toBe(false);
        expect(preview.disabled).toBe(true);
        expect(preview.notice).toContain('Vorschau');
    });

    it('uses the handler for ALTCHA challenges and the site key for reCAPTCHA', () => {
        expect(formView(form, { base: '/', settings: { ...php, spamProtection: 'altcha' }, preview: false }).challengeUrl).toBe('/_forms/challenge.php');
        expect(formView(form, { base: '/', settings: { ...php, spamProtection: 'recaptcha', recaptchaSiteKey: 'site' }, preview: false }).recaptchaSiteKey).toBe('site');
        expect(formView(form, { base: '/', settings: { ...php, recaptchaSiteKey: 'site' }, preview: false }).recaptchaSiteKey).toBeNull();
    });

    it('defaults texts by language and takes overrides', () => {
        const english = formView({ ...form, locale: 'en', content: { ...form.content, submitLabel: null } }, { base: '/', settings: php, preview: false, messages: { required: 'Needed!' } });

        expect(english.submitLabel).toBe('Send');
        expect(english.messages.required).toBe('Needed!');
        expect(english.messages.option).toBe('Please choose one of the options.');
    });

    it('accepts the data of a form entry from the loader', () => {
        const type = defineForm();
        expectTypeOf<InferEntry<typeof type>>().toMatchTypeOf<TaloredFormData>();
    });
});

describe('messages', () => {
    it('are specific for invalid formats and checkboxes', () => {
        const messages = formMessages('en');

        expect(fieldMessage(messages, 'invalid', 'email')).toBe('Please enter a valid email address.');
        expect(fieldMessage(messages, 'invalid', 'text')).toBe('Please check this entry.');
        expect(fieldMessage(messages, 'required', 'checkbox')).toBe('Please tick this box.');
        expect(Object.keys(formMessages('de')).sort()).toEqual(Object.keys(messages).sort());
    });
});

describe('submissionInput()', () => {
    it('keeps strings and turns repeated names into lists', () => {
        expect(
            submissionInput([
                ['name', 'Anna'],
                ['tag', 'a'],
                ['tag', 'b'],
                ['tag', 'c'],
            ]),
        ).toEqual({ name: 'Anna', tag: ['a', 'b', 'c'] });
    });
});
