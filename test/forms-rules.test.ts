import { describe, expect, it } from 'vitest';
import { formRules, validateSubmission, type FormRules } from '../src/forms/rules.js';
import { conformance } from './fixtures/forms.js';

describe('formRules() (conformance)', () => {
    for (const item of conformance.rules) {
        it(item.name, () => {
            expect(formRules(item.id, item.content)).toEqual(item.expected);
        });
    }
});

describe('validateSubmission() (conformance)', () => {
    const rules = new Map(conformance.rules.map((item) => [item.id, item.expected as FormRules]));

    for (const item of conformance.validation) {
        it(item.name, () => {
            const result = validateSubmission(rules.get(item.rules)!, item.input);

            expect(result.errors).toEqual(item.errors);
            expect(result.values).toEqual(item.values);
        });
    }

    it('lone surrogates are not valid text', () => {
        const result = validateSubmission(rules.get('01JDFORMCONTACT00000000000')!, { name: 'An\ud800na' });

        expect(result.errors.name).toBe('invalid');
        expect(result.values.name).toBe('');
    });

    it('ignores inherited keys of the input', () => {
        const rulesOf = { id: 'x', fields: [{ key: 'toString', type: 'text' as const, label: 'x', required: true }] };

        expect(validateSubmission(rulesOf, {}).errors).toEqual({ toString: 'required' });
    });
});
