import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * The forms conformance cases (openapi/forms-conformance.json, a copy of the app
 * repo's; `npm run sync:api`). Strings may be `{ $repeat: [s, n] }` or
 * `{ $concat: [...] }`: expand() turns them into plain values.
 */
export interface Conformance {
    rules: { name: string; id: string; content: unknown; expected: unknown }[];
    validation: { name: string; rules: string; input: Record<string, unknown>; errors: Record<string, string>; values: Record<string, unknown> }[];
    injectedFields: { name: string; fieldTypes: string[]; pageTypes: string[]; expected: Record<string, unknown> }[];
}

export function expand(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(expand);

    if (typeof value === 'object' && value !== null) {
        const record = value as Record<string, unknown>;

        if (Array.isArray(record.$repeat)) {
            const [part, times] = record.$repeat as [unknown, number];

            return String(expand(part)).repeat(times);
        }

        if (Array.isArray(record.$concat)) return (record.$concat as unknown[]).map((part) => String(expand(part))).join('');

        return Object.fromEntries(Object.entries(record).map(([key, item]) => [key, expand(item)]));
    }

    return value;
}

export const conformancePath = fileURLToPath(new URL('../../openapi/forms-conformance.json', import.meta.url));

const parsed = expand(JSON.parse(readFileSync(conformancePath, 'utf8'))) as Conformance;

// The fixture is written by PHP's json_encode, which turns an empty object into `[]`.
const asObject = (value: unknown) => (Array.isArray(value) && value.length === 0 ? {} : value);

export const conformance: Conformance = {
    ...parsed,
    validation: parsed.validation.map((item) => ({
        ...item,
        input: asObject(item.input) as Record<string, unknown>,
        errors: asObject(item.errors) as Record<string, string>,
        values: asObject(item.values) as Record<string, unknown>,
    })),
};
