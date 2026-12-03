/**
 * Copies the API contract from the Talored app repo (its single source of truth,
 * openapi/v1.yaml, and the forms conformance cases openapi/forms-conformance.json)
 * into this repo, then regenerates the loader types:
 *
 *   npm run sync:api                       # expects ../talored next to this repo
 *   TALORED_REPO=/path/to/talored npm run sync:api
 *
 * The copy is committed, so CI here can check the generated types without the app repo.
 */
import { execSync } from 'node:child_process';
import { copyFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const repo = resolve(process.env.TALORED_REPO ?? '../talored');
for (const file of ['openapi/v1.yaml', 'openapi/forms-conformance.json']) {
    const source = resolve(repo, file);

    if (!existsSync(source)) {
        console.error(`${source} not found. Set TALORED_REPO to a checkout of the Talored app repo.`);
        process.exit(1);
    }

    copyFileSync(source, file);
    console.log(`${file} copied from ${source}`);
}

execSync('npm run generate:api', { stdio: 'inherit' });
