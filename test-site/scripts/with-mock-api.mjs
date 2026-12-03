/**
 * Runs a command with TALORED_API_URL/TALORED_TOKEN pointing at the mock API,
 * e.g. `node scripts/with-mock-api.mjs astro check` (CI has no CMS).
 */
import { spawn } from 'node:child_process';
import { startMockApi } from './mock-api.mjs';

const [command, ...args] = process.argv.slice(2);
const server = await startMockApi();
const child = spawn('npx', [command, ...args], {
    stdio: 'inherit',
    env: { ...process.env, TALORED_API_URL: `http://127.0.0.1:${server.address().port}`, TALORED_TOKEN: 'mock-delivery' },
});

child.on('exit', (code) => {
    server.close();
    process.exit(code ?? 1);
});
