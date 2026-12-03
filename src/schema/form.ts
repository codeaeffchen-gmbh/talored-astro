import { FORM_FIELD_TYPES, type FormFieldType } from '../forms/rules.js';
import type { ContentTypeDefinition, Fields } from './types.js';

/**
 * The form content type (docs/forms.md in the app repo): the repo declares which
 * field types clients may use, the CMS appends the form builder's fields to the
 * type (like `seo` on routable types). These definitions mirror the CMS's
 * (`App\Schema\FormFields::fields()`), so the loader resolves and types them;
 * the conformance fixture (openapi/forms-conformance.json) checks they match.
 */

/** Fields the CMS appends to form types; the repo can't define them. */
export const FORM_RESERVED_FIELDS = ['fields', 'privacy', 'recipients', 'subject', 'submitLabel', 'successMessage'] as const;

export const FORM_TYPE_LABELS: Record<FormFieldType, string> = {
    text: 'Text',
    email: 'Email',
    phone: 'Phone',
    textarea: 'Text area',
    select: 'Dropdown',
    checkbox: 'Checkbox',
    radio: 'Radio buttons',
    date: 'Date',
    number: 'Number',
};

/** The type of the appended fields, for `InferEntry` of form types. */
export type FormFieldsShape = {
    fields: {
        type: 'list';
        fields: {
            type: { type: 'select'; required: true; options: readonly { value: FormFieldType; label: string }[]; default: FormFieldType };
            label: { type: 'text'; required: true };
            key: { type: 'text' };
            placeholder: { type: 'text' };
            help: { type: 'text' };
            required: { type: 'boolean' };
            options: { type: 'list'; fields: { label: { type: 'text'; required: true } } };
        };
    };
    privacy: {
        type: 'group';
        fields: {
            label: { type: 'text'; required: true; default: string };
            page: { type: 'reference'; required: true };
        };
    };
    recipients: { type: 'list'; fields: { email: { type: 'text'; required: true } } };
    subject: { type: 'text' };
    submitLabel: { type: 'text'; default: string };
    successMessage: { type: 'textarea'; default: string };
};

/**
 * The fields the CMS appends to a form type: `fieldTypes` are the allowed types
 * (offered in the fixed order of FORM_FIELD_TYPES), `pageTypes` the routable
 * content types (the privacy page reference may point to them).
 */
export function formFields(fieldTypes: readonly string[], pageTypes: readonly string[]): Fields {
    const types = FORM_FIELD_TYPES.filter((type) => fieldTypes.includes(type));

    return {
        fields: {
            type: 'list',
            label: 'Form fields',
            min: 1,
            max: 50,
            fields: {
                type: {
                    type: 'select',
                    label: 'Type',
                    required: true,
                    options: types.map((type) => ({ value: type, label: FORM_TYPE_LABELS[type] })),
                    default: types[0] ?? 'text',
                },
                label: { type: 'text', label: 'Label', required: true, max: 200 },
                key: { type: 'text', label: 'Key', help: 'Set once by the CMS from the first label. Mails and the site use it; it never changes.', max: 64 },
                placeholder: { type: 'text', label: 'Placeholder', max: 200 },
                help: { type: 'text', label: 'Help text', max: 300 },
                required: { type: 'boolean', label: 'Required' },
                options: {
                    type: 'list',
                    label: 'Options',
                    help: 'Dropdowns and radio buttons only.',
                    max: 50,
                    fields: {
                        label: { type: 'text', label: 'Option', required: true, max: 200 },
                    },
                },
            },
        },
        privacy: {
            type: 'group',
            label: 'Privacy checkbox',
            help: 'Always shown and always required.',
            fields: {
                label: { type: 'text', label: 'Checkbox text', required: true, max: 300, default: 'I agree that my details are used to answer my request.' },
                page: { type: 'reference', label: 'Privacy policy page', required: true, ...(pageTypes.length > 0 ? { to: [...pageTypes] } : {}) },
            },
        },
        recipients: {
            type: 'list',
            label: 'Recipients',
            help: 'Who gets the submissions by mail.',
            min: 1,
            max: 10,
            fields: {
                email: { type: 'text', label: 'Email', required: true, max: 254 },
            },
        },
        subject: { type: 'text', label: 'Mail subject', help: 'Empty: “New message: <form title>”.', max: 200 },
        submitLabel: { type: 'text', label: 'Button text', max: 60, default: 'Send' },
        successMessage: { type: 'textarea', label: 'Success message', max: 1000, default: 'Thank you! We will get back to you soon.' },
    };
}

export function isFormType(type: ContentTypeDefinition): boolean {
    return type.form !== undefined;
}
