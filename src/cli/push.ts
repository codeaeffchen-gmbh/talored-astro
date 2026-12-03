import {
    TaloredClient,
    type ApiSchemaChange,
    type ApiSchemaPushResult,
} from '../api/client.js';
import type { SchemaJson } from '../schema/types.js';
import type { Output } from './output.js';

export interface PushOptions {
    apiUrl: string;
    token: string;
    dryRun: boolean;
    force: boolean;
    fetch?: typeof fetch;
}

type PushResponse = { message?: string; data: ApiSchemaPushResult };

/**
 * `talored schema push`: always a dry run first, so the report is printed before
 * anything is stored. Non-breaking changes are applied, breaking ones need --force.
 * Returns the exit code.
 */
export async function pushSchema(definition: SchemaJson, options: PushOptions, out: Output): Promise<number> {
    const client = new TaloredClient(options);
    const { body: preview } = await client.post<PushResponse>(
        '/schema',
        { definition, dryRun: true },
        [409],
    );
    const report = preview.data;

    if (report.status === 'unchanged') {
        out.log(`Schema unchanged${report.version !== null ? ` (version ${report.version})` : ''}. Nothing to push.`);

        return 0;
    }

    printChanges(report.changes, out);

    if (options.dryRun) {
        out.log(
            report.breaking
                ? '\nDry run: these changes are breaking; pushing them needs --force.'
                : '\nDry run: nothing was stored.',
        );

        return 0;
    }

    if (report.breaking && !options.force) {
        out.error(
            '\nBreaking changes: existing content would become orphaned or invalid (nothing is deleted, it stays in the stored versions).\n' +
                'Check the report above and push again with --force to apply them.',
        );

        return 1;
    }

    const { status, body } = await client.post<PushResponse>(
        '/schema',
        { definition, force: options.force },
        [409],
    );

    if (status === 409 || body.data.status === 'blocked') {
        out.error(`\n${body.message ?? 'The CMS blocked the push because of breaking changes.'} Push again with --force.`);

        return 1;
    }

    if (body.data.status === 'unchanged') {
        out.log('\nSchema unchanged. Nothing to push.');

        return 0;
    }

    out.log(`\nSchema version ${body.data.version} applied.`);

    return 0;
}

export function printChanges(changes: ApiSchemaChange[], out: Output): void {
    if (changes.length === 0) {
        out.log('No changes.');

        return;
    }

    out.log(`${changes.length} change${changes.length === 1 ? '' : 's'}:`);

    for (const change of changes) {
        const affected =
            change.affectedEntries > 0 && !/\baffects?\b/.test(change.message)
                ? ` (${change.affectedEntries} ${change.affectedEntries === 1 ? 'entry' : 'entries'} affected)`
                : '';

        out.log(`  ${change.breaking ? '✗ BREAKING' : '•'} ${change.message}${affected}`);
    }
}
