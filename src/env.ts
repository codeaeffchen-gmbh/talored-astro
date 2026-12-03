import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';

/**
 * Environment of a site: `.env`, then `.env.local`, then the process environment
 * (later wins). Astro does not put `.env` values into `process.env`, so the loader
 * and the CLI read the files themselves.
 */
export function readEnv(root: string, processEnv: NodeJS.ProcessEnv = process.env): Record<string, string | undefined> {
    const values: Record<string, string | undefined> = {};

    for (const file of ['.env', '.env.local']) {
        const path = join(root, file);

        if (existsSync(path)) {
            Object.assign(values, parseEnv(readFileSync(path, 'utf8')));
        }
    }

    for (const [key, value] of Object.entries(processEnv)) {
        if (key.startsWith('TALORED_') && value !== undefined && value !== '') values[key] = value;
    }

    return values;
}

export function parsePinNumber(name: string, value: string | undefined): number | undefined {
    if (value === undefined || value.trim() === '') return undefined;

    const number = Number(value);

    if (!Number.isInteger(number) || number < 1) {
        throw new Error(`${name} must be a positive integer, got "${value}".`);
    }

    return number;
}
