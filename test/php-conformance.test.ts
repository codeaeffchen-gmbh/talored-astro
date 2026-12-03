import { describe, expect, it } from 'vitest';
import { conformance } from './fixtures/forms.js';
import { php, phpCall } from './php/helpers.js';

describe.skipIf(!php)('PHP handler: submission checks (conformance)', () => {
    const rules = new Map(conformance.rules.map((item) => [item.id, item.expected]));
    const results = php
        ? phpCall<{ errors: Record<string, string>; values: Record<string, unknown> }>(
              conformance.validation.map((item) => ({ call: 'validate', args: [rules.get(item.rules), item.input] })),
          )
        : [];

    conformance.validation.forEach((item, index) => {
        it(item.name, () => {
            expect(results[index]?.ok).toBe(true);
            expect(results[index]?.result?.errors).toEqual(item.errors);
            expect(results[index]?.result?.values).toEqual(item.values);
        });
    });
});
