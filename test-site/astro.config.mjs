import { defineConfig } from 'astro/config';
import talored from '@talored/astro/integration';

// talored(): images from the CMS are optimised at build time; preview builds
// (TALORED_TARGET=preview) are built for /_preview/ with noindex.
export default defineConfig({
    integrations: [talored()],
});
