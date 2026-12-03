import { spawnSync } from 'node:child_process';

/** Whether a PHP CLI is available (the handler tests are skipped without one). */
export const php = (() => {
    const result = spawnSync('php', ['-r', 'echo PHP_VERSION;'], { encoding: 'utf8' });

    return result.status === 0 ? result.stdout.trim() : null;
})();

if (!php) console.warn('[talored] php not found: the PHP form handler tests are skipped. Install PHP 8.1+ to run them.');

/** Calls functions of php/submit.php (library mode) through test/php/run.php. */
export function phpCall<T = unknown>(calls: { call: string; args: unknown[] }[], env: NodeJS.ProcessEnv = {}): { ok: boolean; result?: T; error?: string }[] {
    const result = spawnSync('php', [new URL('./run.php', import.meta.url).pathname], {
        input: JSON.stringify(calls),
        encoding: 'utf8',
        env: { ...process.env, ...env },
    });

    if (result.status !== 0) throw new Error(`php failed: ${result.stderr || result.stdout}`);

    return JSON.parse(result.stdout) as { ok: boolean; result?: T; error?: string }[];
}
