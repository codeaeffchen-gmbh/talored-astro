/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
import { validateSubmission, type FieldErrorCode, type FormRules } from './rules.js';
import { fieldMessage, submissionInput, type FormMessages } from './view.js';

/*
 * The browser side of <TaloredForm> (bundled by Astro with the page, no CDN):
 * validates with the same rules as the PHP handler and the CMS, measures how
 * long the form was shown (time check), loads ALTCHA or reCAPTCHA (after
 * consent) and sends with fetch. Without JavaScript the form posts normally and
 * the handler redirects back with `?talored-form=sent|error`.
 */

declare global {
    interface Window {
        /** Consent from the site's cookie banner, e.g. `['recaptcha']` (docs/forms.md). */
        taloredConsent?: string[];
        grecaptcha?: { ready: (callback: () => void) => void; execute: (siteKey: string, options: { action: string }) => Promise<string> };
    }
}

interface Response {
    ok: boolean;
    message?: string;
    errors?: Record<string, string>;
}

let recaptchaLoading: Promise<void> | null = null;

/** Loads Google's script once, only after consent. */
function loadRecaptcha(siteKey: string): Promise<void> {
    recaptchaLoading ??= new Promise((resolve, reject) => {
        const script = document.createElement('script');

        script.src = `https://www.google.com/recaptcha/api.js?render=${encodeURIComponent(siteKey)}`;
        script.async = true;
        script.onload = () => window.grecaptcha?.ready(() => resolve()) ?? resolve();
        script.onerror = () => reject(new Error('reCAPTCHA could not be loaded.'));
        document.head.append(script);
    });

    return recaptchaLoading;
}

function hasConsent(detail: unknown): boolean {
    return Array.isArray(detail) && detail.includes('recaptcha');
}

/** Sets up every <TaloredForm> on the page (safe to call more than once). */
export function initForms(root: ParentNode = document): void {
    for (const form of root.querySelectorAll<HTMLFormElement>('form[data-talored-form]')) {
        if (form.dataset.taloredReady) continue;

        form.dataset.taloredReady = '1';
        setUp(form);
    }
}

function setUp(form: HTMLFormElement): void {
    const shownAt = performance.now();
    const rules = JSON.parse(form.dataset.rules ?? '{"id":"","fields":[]}') as FormRules;
    const messages = JSON.parse(form.dataset.messages ?? '{}') as FormMessages;
    const status = form.querySelector<HTMLElement>('[data-talored-status]');
    const submit = form.querySelector<HTMLButtonElement>('[type="submit"]');
    const siteKey = form.dataset.recaptcha ?? '';

    const showStatus = (text: string, kind: 'success' | 'error' | 'info') => {
        if (!status) return;

        status.textContent = text;
        status.dataset.kind = kind;
        status.hidden = text === '';
    };

    const showErrors = (errors: Record<string, string>) => {
        let first: HTMLElement | null = null;

        for (const field of rules.fields) {
            const code = errors[field.key] as FieldErrorCode | undefined;
            const error = form.querySelector<HTMLElement>(`[data-error-for="${CSS.escape(field.key)}"]`);
            const controls = form.querySelectorAll<HTMLElement>(`[name="${CSS.escape(field.key)}"]`);

            if (error) {
                error.textContent = code ? fieldMessage(messages, code, field.type) : '';
                error.hidden = !code;
            }

            for (const control of controls) {
                if (code) control.setAttribute('aria-invalid', 'true');
                else control.removeAttribute('aria-invalid');
            }

            if (code && !first) first = controls[0] ?? null;
        }

        return first;
    };

    // Back from a submission without JavaScript (303 from the handler).
    const params = new URLSearchParams(location.search);

    if (params.has('talored-form') && location.hash === `#${form.id}`) {
        const sent = params.get('talored-form') === 'sent';

        showStatus(sent ? (form.dataset.success ?? '') : messages.error, sent ? 'success' : 'error');
    }

    // ALTCHA: the widget module (bundled, no CDN) is only loaded when a form uses it.
    if (form.querySelector('altcha-widget')) {
        const german = (form.dataset.locale ?? '').toLowerCase().startsWith('de');

        void (german ? import('altcha/i18n') : import('altcha'));
    }

    // reCAPTCHA: only after consent (window.taloredConsent or the talored:consent event).
    if (siteKey) {
        if (hasConsent(window.taloredConsent)) void loadRecaptcha(siteKey).catch(() => undefined);

        document.addEventListener('talored:consent', (event) => {
            if (hasConsent((event as CustomEvent).detail)) void loadRecaptcha(siteKey).catch(() => undefined);
        });
    }

    form.addEventListener('input', (event) => {
        const target = event.target as HTMLInputElement | null;

        if (!target?.name || target.getAttribute('aria-invalid') !== 'true') return;

        const { errors } = validateSubmission(rules, submissionInput(new FormData(form).entries()));

        if (!errors[target.name]) {
            const error = form.querySelector<HTMLElement>(`[data-error-for="${CSS.escape(target.name)}"]`);

            for (const control of form.querySelectorAll(`[name="${CSS.escape(target.name)}"]`)) control.removeAttribute('aria-invalid');
            if (error) error.hidden = true;
        }
    });

    form.addEventListener('submit', async (event) => {
        event.preventDefault();

        if (form.dataset.disabled || form.dataset.sending) return;

        const data = new FormData(form);
        const { errors } = validateSubmission(rules, submissionInput(data.entries()));
        const first = showErrors(errors);

        if (first) {
            showStatus(messages.summary, 'error');
            first.focus();

            return;
        }

        data.set('_t', String(Math.round(performance.now() - shownAt)));
        form.dataset.sending = '1';
        if (submit) submit.disabled = true;
        showStatus(messages.sending, 'info');

        try {
            if (siteKey && window.grecaptcha && recaptchaLoading) {
                data.set('g-recaptcha-response', await window.grecaptcha.execute(siteKey, { action: 'submit' }));
            }

            const response = await fetch(form.action, { method: 'POST', body: data, headers: { Accept: 'application/json' } });
            const body = (await response.json().catch(() => ({ ok: false, errors: { _form: 'server' } }))) as Response;

            // An ALTCHA solution is accepted once: the next message needs a new one.
            const resetAltcha = () => (form.querySelector('altcha-widget') as (HTMLElement & { reset?: () => void }) | null)?.reset?.();

            if (body.ok) {
                form.reset();
                resetAltcha();
                showErrors({});
                showStatus(body.message || (form.dataset.success ?? ''), 'success');

                return;
            }

            const errors = body.errors ?? { _form: 'server' };
            const formError = errors._form;

            showErrors(errors)?.focus();
            showStatus(formError ? (messages[formError as keyof FormMessages] ?? messages.server) : messages.summary, 'error');

            if (formError === 'captcha') resetAltcha();
        } catch {
            showStatus(messages.network, 'error');
        } finally {
            delete form.dataset.sending;
            if (submit) submit.disabled = false;
        }
    });
}
