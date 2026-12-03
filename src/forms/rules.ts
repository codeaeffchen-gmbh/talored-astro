/*
 * Form validation rules (format 1) and the submission checks, exactly as in the
 * CMS (`App\Forms\FormRules`) and the PHP handler (php/submit.php): the same
 * rules run in the browser, on the client's hosting and in the CMS endpoint
 * (docs/forms.md in the app repo). openapi/forms-conformance.json holds the
 * cases all three implementations must pass.
 *
 * Pure and browser-safe: <TaloredForm>'s script bundles this file.
 */

/** The field types of form fields, in the order the CMS's form builder offers them. */
export const FORM_FIELD_TYPES = ['text', 'email', 'phone', 'textarea', 'select', 'checkbox', 'radio', 'date', 'number'] as const;

export type FormFieldType = (typeof FORM_FIELD_TYPES)[number];

/** Key of the privacy checkbox every form has (last field of the rules). */
export const PRIVACY_KEY = 'privacy';

export interface FormFieldRule {
    key: string;
    type: FormFieldType;
    label: string;
    required: boolean;
    /** `select` and `radio` only: the option labels (the submitted value is the label). */
    options?: string[];
}

export interface FormRules {
    /** Form entry ID. */
    id: string;
    fields: FormFieldRule[];
}

export type FieldErrorCode = 'required' | 'invalid' | 'tooLong' | 'option';

/** Form-level error codes (under `_form` in responses). */
export type FormErrorCode = 'spam' | 'captcha' | 'notFound' | 'tooLarge' | 'rateLimited' | 'server';

export interface SubmissionResult {
    /** Failing fields only: key → code. */
    errors: Record<string, FieldErrorCode>;
    /** Every rule key → normalised string, checkboxes true/false. */
    values: Record<string, string | boolean>;
}

/** Longest allowed value per type, in Unicode code points. */
export const FORM_LIMITS: Record<Exclude<FormFieldType, 'checkbox'>, number> = {
    text: 200,
    email: 254,
    phone: 40,
    textarea: 5000,
    date: 10,
    number: 40,
    select: 200,
    radio: 200,
};

const WITH_OPTIONS: readonly string[] = ['select', 'radio'];

// "WS" of docs/forms.md: ASCII whitespace, Unicode Zs, U+2028, U+2029, U+FEFF.
const WS = '\\t\\n\\v\\f\\r \\p{Zs}\\u2028\\u2029\\ufeff';
const TRIM = new RegExp(`^[${WS}]+|[${WS}]+$`, 'gu');
const EMAIL = new RegExp(`^[^${WS}@]+@[^${WS}@]+\\.[^${WS}@]+$`, 'u');
const PHONE = /^[0-9 +()/.-]+$/;
const NUMBER = /^-?[0-9]+([.,][0-9]+)?$/;
const DATE = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;
// eslint-disable-next-line no-control-regex
const CONTROL_TEXTAREA = /[\u0000-\u0008\u000b-\u001f\u007f]/;

const isObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

const trim = (value: string) => value.replace(TRIM, '');

const isFormFieldType = (value: unknown): value is FormFieldType =>
    typeof value === 'string' && (FORM_FIELD_TYPES as readonly string[]).includes(value);

/**
 * The rules of a form entry (its content as the Delivery API or the loader
 * delivers it): fields in form order, items without a key or with an unknown type
 * left out, the privacy checkbox last.
 */
export function formRules(id: string, content: unknown): FormRules {
    const data = isObject(content) ? content : {};
    const items = Array.isArray(data.fields) ? data.fields : [];
    const fields: FormFieldRule[] = [];

    for (const item of items) {
        if (!isObject(item) || typeof item.key !== 'string' || item.key === '' || !isFormFieldType(item.type)) continue;

        const rule: FormFieldRule = {
            key: item.key,
            type: item.type,
            label: typeof item.label === 'string' ? trim(item.label) : '',
            required: item.required === true,
        };

        if (WITH_OPTIONS.includes(item.type)) {
            rule.options = (Array.isArray(item.options) ? item.options : [])
                .map((option) => (isObject(option) && typeof option.label === 'string' ? trim(option.label) : ''))
                .filter((label) => label !== '');
        }

        fields.push(rule);
    }

    const privacy = isObject(data.privacy) ? data.privacy : {};

    fields.push({
        key: PRIVACY_KEY,
        type: 'checkbox',
        label: typeof privacy.label === 'string' ? trim(privacy.label) : '',
        required: true,
    });

    return { id, fields };
}

/** Year 0001–9999, month 01–12, day within the month (Gregorian leap years). */
function isDate(value: string): boolean {
    const match = DATE.exec(value);

    if (!match) return false;

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);

    if (year < 1 || month < 1 || month > 12 || day < 1) return false;

    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0;

    return day <= days;
}

function isPhone(value: string): boolean {
    return PHONE.test(value) && (value.match(/[0-9]/g)?.length ?? 0) >= 5;
}

/** Valid UTF-16 (no lone surrogates): what a browser or the PHP side would see as valid UTF-8. */
function isWellFormed(value: string): boolean {
    return !/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(value);
}

function check(rule: FormFieldRule, raw: unknown): { value: string | boolean; error: FieldErrorCode | null } {
    const empty = rule.type === 'checkbox' ? false : '';

    if (raw !== undefined && raw !== null && typeof raw !== 'string') return { value: empty, error: 'invalid' };
    if (typeof raw === 'string' && !isWellFormed(raw)) return { value: empty, error: 'invalid' };

    const value = trim((raw ?? '').replace(/\r\n?/g, '\n'));

    if (value === '') return { value: empty, error: rule.required ? 'required' : null };
    if (rule.type === 'checkbox') return { value: true, error: null };

    if ([...value].length > FORM_LIMITS[rule.type]) return { value, error: 'tooLong' };
    if ((rule.type === 'textarea' ? CONTROL_TEXTAREA : CONTROL).test(value)) return { value, error: 'invalid' };

    switch (rule.type) {
        case 'email':
            return { value, error: EMAIL.test(value) ? null : 'invalid' };
        case 'phone':
            return { value, error: isPhone(value) ? null : 'invalid' };
        case 'date':
            return { value, error: isDate(value) ? null : 'invalid' };
        case 'number':
            return { value, error: NUMBER.test(value) ? null : 'invalid' };
        case 'select':
        case 'radio':
            return { value, error: (rule.options ?? []).includes(value) ? null : 'option' };
        default:
            return { value, error: null };
    }
}

/**
 * Checks posted values against the rules (docs/forms.md, *Checking a
 * submission*). `input` maps field keys to the posted values: strings, a missing
 * key for an unchecked checkbox; anything else (e.g. arrays from `name[]=`) is invalid.
 */
export function validateSubmission(rules: FormRules, input: Record<string, unknown>): SubmissionResult {
    const errors: Record<string, FieldErrorCode> = {};
    const values: Record<string, string | boolean> = {};

    for (const rule of rules.fields) {
        const { value, error } = check(rule, Object.prototype.hasOwnProperty.call(input, rule.key) ? input[rule.key] : undefined);

        values[rule.key] = value;
        if (error !== null) errors[rule.key] = error;
    }

    return { errors, values };
}
