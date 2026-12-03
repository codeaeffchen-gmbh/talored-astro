#!/usr/bin/env node
import { pathToFileURL } from 'node:url';
import { realpathSync } from 'node:fs';
import { readEnv } from '../env.js';
import { toSchemaJson } from '../schema/json.js';
import { loadConfig } from './config.js';
import { init } from './init.js';
import { consoleOutput, type Output } from './output.js';
import { pushSchema } from './push.js';
import { formsConfig } from './forms.js';

const HELP = `Usage: talored <command>

Commands:
  init [--deploy=rsync|ftp|hook]
                               Scaffold talored.config.ts, content config, routes and the
                               GitHub workflow (optionally with an example deploy job)
  schema print                 Print the schema JSON sent to the CMS
  schema push [--dry-run] [--force]
                               Push the schema (dry run first; breaking changes need --force)
  forms config                 Print a talored-forms.php template for the PHP form handler
                               (SMTP, a fresh ALTCHA key); put it above the web root

Environment (.env, .env.local or the shell):
  TALORED_API_URL              Base URL of the CMS, e.g. https://talored.ddev.site
  TALORED_MANAGEMENT_TOKEN     Management token (schema push)
  TALORED_TOKEN                Delivery or preview token (builds)
`;

export interface CliContext {
    cwd: string;
    env?: NodeJS.ProcessEnv;
    fetch?: typeof fetch;
    out?: Output;
}

/** Runs the CLI and returns the exit code (tests call this directly). */
export async function runCli(argv: string[], context: CliContext): Promise<number> {
    const out = context.out ?? consoleOutput;
    const flags = new Set(argv.filter((arg) => arg.startsWith('--')));
    const [command, subcommand] = argv.filter((arg) => !arg.startsWith('--'));

    try {
        if (!command || flags.has('--help')) {
            out.log(HELP);

            return flags.has('--help') ? 0 : 1;
        }

        if (command === 'init') {
            const deploy = argv.find((arg) => arg.startsWith('--deploy='))?.slice('--deploy='.length);

            return await init(context.cwd, out, { deploy });
        }

        if (command === 'schema' && subcommand === 'print') {
            const { config } = await loadConfig(context.cwd);
            out.log(JSON.stringify(toSchemaJson(config), null, 4));

            return 0;
        }

        if (command === 'forms' && subcommand === 'config') {
            out.log(formsConfig());

            return 0;
        }

        if (command === 'schema' && subcommand === 'push') {
            const env = readEnv(context.cwd, context.env ?? process.env);
            const apiUrl = env.TALORED_API_URL;
            const token = env.TALORED_MANAGEMENT_TOKEN;

            if (!apiUrl) throw new Error('TALORED_API_URL is not set (base URL of the CMS, e.g. https://talored.ddev.site).');
            if (!token) throw new Error('TALORED_MANAGEMENT_TOKEN is not set. Schema push needs a management token of the space.');

            const { path, config } = await loadConfig(context.cwd);
            const definition = toSchemaJson(config);

            out.log(`Pushing ${path.slice(context.cwd.length + 1)} to ${apiUrl}`);

            return await pushSchema(
                definition,
                { apiUrl, token, dryRun: flags.has('--dry-run'), force: flags.has('--force'), fetch: context.fetch },
                out,
            );
        }

        out.error(`Unknown command: ${argv.join(' ')}\n\n${HELP}`);

        return 1;
    } catch (error) {
        out.error(`Error: ${error instanceof Error ? error.message : String(error)}`);

        return 1;
    }
}

const invokedDirectly = (() => {
    try {
        return import.meta.url === pathToFileURL(realpathSync(process.argv[1] ?? '')).href;
    } catch {
        return false;
    }
})();

if (invokedDirectly) {
    runCli(process.argv.slice(2), { cwd: process.cwd() }).then((code) => {
        process.exitCode = code;
    });
}
