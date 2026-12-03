import { defineMenu } from '@talored/astro/schema';

// Editors fill it in the CMS ("Fill from page tree"); two levels.
export default defineMenu({ name: 'mainMenu', label: 'Main navigation', maxDepth: 2 });
