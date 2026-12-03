import { formRules, FORM_FIELD_TYPES, PRIVACY_KEY, type FieldErrorCode, type FormErrorCode, type FormFieldType, type FormRules } from './rules.js';

/*
 * What <TaloredForm> renders, as a pure function of the form entry and the
 * space's form settings (testable without Astro). Browser-safe.
 */

/** `entry.data` of a form entry, as the loader delivers it (loose, so any form type fits). */
export interface TaloredFormData {
    id: string;
    title: string;
    locale: string;
    content: {
        fields?: ReadonlyArray<{
            _key?: string;
            type: string;
            label: string | null;
            key: string | null;
            placeholder?: string | null;
            help?: string | null;
            required?: boolean;
            options?: ReadonlyArray<{ label: string | null }>;
        }>;
        privacy?: { label?: string | null; page?: { url: string | null } | null } | null;
        submitLabel?: string | null;
        successMessage?: string | null;
    };
}

export interface FormSettings {
    delivery: 'php' | 'cms';
    spamProtection: 'honeypot' | 'altcha' | 'recaptcha';
    recaptchaSiteKey: string | null;
    endpoint: string | null;
}

export type FormMessageKey =
    | FieldErrorCode
    | `invalid.${'email' | 'phone' | 'date' | 'number'}`
    | 'requiredCheckbox'
    | FormErrorCode
    | 'network'
    | 'error'
    | 'summary'
    | 'sending'
    | 'previewDisabled'
    | 'privacyLink'
    | 'requiredHint';

export type FormMessages = Record<FormMessageKey, string>;

const en: FormMessages = {
    required: 'Please fill in this field.',
    requiredCheckbox: 'Please tick this box.',
    invalid: 'Please check this entry.',
    'invalid.email': 'Please enter a valid email address.',
    'invalid.phone': 'Please enter a valid phone number.',
    'invalid.date': 'Please enter a valid date.',
    'invalid.number': 'Please enter a number.',
    tooLong: 'This text is too long.',
    option: 'Please choose one of the options.',
    spam: 'Your message looks like spam. Please wait a moment and send it again.',
    captcha: 'The spam check failed. Please try again.',
    notFound: 'This form is not available at the moment.',
    tooLarge: 'Your message is too long.',
    rateLimited: 'Too many messages. Please try again in a few minutes.',
    server: 'Your message could not be sent. Please try again later.',
    network: 'Your message could not be sent. Please check your connection and try again.',
    error: 'Your message could not be sent. Please check your entries and try again.',
    summary: 'Please check the marked fields.',
    sending: 'Sending …',
    previewDisabled: 'Preview: this form does not send from here. It works on the live site once the form is published.',
    privacyLink: 'Privacy policy',
    requiredHint: 'required',
};

const de: FormMessages = {
    required: 'Bitte füllen Sie dieses Feld aus.',
    requiredCheckbox: 'Bitte setzen Sie hier einen Haken.',
    invalid: 'Bitte prüfen Sie diese Eingabe.',
    'invalid.email': 'Bitte geben Sie eine gültige E-Mail-Adresse ein.',
    'invalid.phone': 'Bitte geben Sie eine gültige Telefonnummer ein.',
    'invalid.date': 'Bitte geben Sie ein gültiges Datum ein.',
    'invalid.number': 'Bitte geben Sie eine Zahl ein.',
    tooLong: 'Dieser Text ist zu lang.',
    option: 'Bitte wählen Sie eine der Möglichkeiten.',
    spam: 'Ihre Nachricht wurde als Spam eingestuft. Bitte warten Sie einen Moment und senden Sie sie erneut.',
    captcha: 'Die Spam-Prüfung ist fehlgeschlagen. Bitte versuchen Sie es erneut.',
    notFound: 'Dieses Formular ist im Moment nicht verfügbar.',
    tooLarge: 'Ihre Nachricht ist zu lang.',
    rateLimited: 'Zu viele Nachrichten. Bitte versuchen Sie es in ein paar Minuten erneut.',
    server: 'Ihre Nachricht konnte nicht gesendet werden. Bitte versuchen Sie es später erneut.',
    network: 'Ihre Nachricht konnte nicht gesendet werden. Bitte prüfen Sie Ihre Verbindung und versuchen Sie es erneut.',
    error: 'Ihre Nachricht konnte nicht gesendet werden. Bitte prüfen Sie Ihre Eingaben und versuchen Sie es erneut.',
    summary: 'Bitte prüfen Sie die markierten Felder.',
    sending: 'Wird gesendet …',
    previewDisabled: 'Vorschau: Dieses Formular sendet von hier aus nicht. Auf der Website funktioniert es, sobald es veröffentlicht ist.',
    privacyLink: 'Datenschutzerklärung',
    requiredHint: 'Pflichtfeld',
};

/** Built-in messages: German for `de*` locales, otherwise English. */
export function formMessages(locale: string, overrides: Partial<FormMessages> = {}): FormMessages {
    return { ...(locale.toLowerCase().startsWith('de') ? de : en), ...overrides };
}

/** The message for a field error (type-specific for `invalid`, checkbox wording for `required`). */
export function fieldMessage(messages: FormMessages, code: FieldErrorCode, type: FormFieldType): string {
    if (code === 'required' && type === 'checkbox') return messages.requiredCheckbox;
    if (code === 'invalid' && (type === 'email' || type === 'phone' || type === 'date' || type === 'number')) return messages[`invalid.${type}`];

    return messages[code];
}

export interface FormViewField {
    key: string;
    type: FormFieldType;
    label: string;
    required: boolean;
    placeholder: string | null;
    help: string | null;
    options: string[];
    /** Element IDs: the control, its help text and its error message. */
    inputId: string;
    helpId: string | null;
    errorId: string;
    /** `aria-describedby` of the control. */
    describedBy: string;
    /** Only the privacy checkbox: its policy page. */
    privacyUrl?: string | null;
}

export interface FormView {
    /** `id` of the <form> (`talored-form-<entry id>`; the no-JavaScript redirect jumps to it). */
    elementId: string;
    formId: string;
    locale: string;
    action: string;
    /** No sending from here (CMS endpoint in a preview build): show `notice`. */
    disabled: boolean;
    notice: string | null;
    rules: FormRules;
    fields: FormViewField[];
    privacy: FormViewField;
    submitLabel: string;
    successMessage: string;
    spamProtection: FormSettings['spamProtection'];
    /** ALTCHA challenge URL (spam protection `altcha`). */
    challengeUrl: string | null;
    recaptchaSiteKey: string | null;
    messages: FormMessages;
}

const slug = (value: string) => value.replace(/[^A-Za-z0-9_-]/g, '-');

export function formView(
    form: TaloredFormData,
    options: { base: string; settings: FormSettings; preview: boolean; messages?: Partial<FormMessages> },
): FormView {
    const messages = formMessages(form.locale, options.messages);
    const rules = formRules(form.id, form.content);
    const elementId = `talored-form-${slug(form.id)}`;
    const items = new Map((form.content.fields ?? []).filter((item) => item.key).map((item) => [item.key as string, item]));
    const field = (rule: FormRules['fields'][number]): FormViewField => {
        const item = items.get(rule.key);
        const inputId = `${elementId}-${slug(rule.key)}`;
        const help = rule.key !== PRIVACY_KEY && typeof item?.help === 'string' && item.help.trim() !== '' ? item.help : null;
        const helpId = help ? `${inputId}-help` : null;
        const errorId = `${inputId}-error`;

        return {
            key: rule.key,
            type: rule.type,
            label: rule.label,
            required: rule.required,
            placeholder: rule.key !== PRIVACY_KEY && typeof item?.placeholder === 'string' && item.placeholder !== '' ? item.placeholder : null,
            help,
            options: rule.options ?? [],
            inputId,
            helpId,
            errorId,
            describedBy: [helpId, errorId].filter(Boolean).join(' '),
        };
    };

    const fields = rules.fields.filter((rule) => rule.key !== PRIVACY_KEY).map(field);
    const privacyRule = rules.fields.find((rule) => rule.key === PRIVACY_KEY) ?? { key: PRIVACY_KEY, type: 'checkbox' as const, label: '', required: true };
    const privacy = { ...field(privacyRule), privacyUrl: form.content.privacy?.page?.url ?? null };

    const base = options.base.replace(/\/+$/, '');
    const { settings } = options;
    const endpoint = settings.endpoint?.replace(/\/+$/, '') ?? null;
    const cms = settings.delivery === 'cms';
    const id = encodeURIComponent(form.id);
    const action = cms ? (endpoint ? `${endpoint}/${id}/submit` : '') : `${base}/_forms/submit.php`;
    const disabled = cms && (options.preview || endpoint === null);

    return {
        elementId,
        formId: form.id,
        locale: form.locale,
        action,
        disabled,
        notice: cms && options.preview ? messages.previewDisabled : null,
        rules,
        fields,
        privacy,
        submitLabel: form.content.submitLabel?.trim() || (form.locale.toLowerCase().startsWith('de') ? 'Senden' : 'Send'),
        successMessage: form.content.successMessage?.trim() || '',
        spamProtection: settings.spamProtection,
        challengeUrl: settings.spamProtection === 'altcha' ? (cms ? (endpoint ? `${endpoint}/${id}/challenge` : null) : `${base}/_forms/challenge.php`) : null,
        recaptchaSiteKey: settings.spamProtection === 'recaptcha' ? settings.recaptchaSiteKey : null,
        messages,
    };
}

/** Form values for validateSubmission(): one string per name; a name sent twice is a list (invalid). */
export function submissionInput(entries: Iterable<[string, unknown]>): Record<string, unknown> {
    const input: Record<string, unknown> = {};

    for (const [name, value] of entries) {
        const text = typeof value === 'string' ? value : null;

        if (Object.prototype.hasOwnProperty.call(input, name)) {
            const current = input[name];
            input[name] = Array.isArray(current) ? [...current, text] : [current, text];
        } else {
            input[name] = text;
        }
    }

    return input;
}

export { FORM_FIELD_TYPES };
