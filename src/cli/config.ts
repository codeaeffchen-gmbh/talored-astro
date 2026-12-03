import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createJiti } from 'jiti';
import type { TaloredConfig } from '../schema/types.js';

export const CONFIG_FILES = [
    'talored.config.ts',
    'talored.config.mts',
    'talored.config.js',
    'talored.config.mjs',
];

export function findConfig(cwd: string): string | null {
    for (const file of CONFIG_FILES) {
        const path = join(cwd, file);

        if (existsSync(path)) return path;
    }

    return null;
}

/** Loads talored.config.ts (TypeScript via jiti, no build step needed). */
export async function loadConfig(cwd: string): Promise<{ path: string; config: TaloredConfig }> {
    const path = findConfig(cwd);

    if (!path) {
        throw new Error(
            `No talored.config.ts found in ${cwd}. Run \`npx talored init\` or create one with defineConfig() from '@talored/astro/schema'.`,
        );
    }

    const jiti = createJiti(import.meta.url, { moduleCache: false });
    const config = await jiti.import<TaloredConfig>(path, { default: true });

    if (!config || typeof config !== 'object' || !Array.isArray(config.contentTypes)) {
        throw new Error(`${path} must export default defineConfig({ contentTypes: [...], globals: [...] }).`);
    }

    return { path, config };
}
