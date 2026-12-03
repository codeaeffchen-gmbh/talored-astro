import { defineConfig } from '@talored/astro/schema';
import blogPost from './src/content-types/blog-post';
import form from './src/content-types/form';
import mainMenu from './src/content-types/menu';
import page from './src/content-types/page';
import settings from './src/content-types/settings';
import site from './src/content-types/site';
import teamMember from './src/content-types/team-member';

// Everything the CMS needs to know about this site. `npx talored schema push` sends it.
export default defineConfig({
    contentTypes: [page, blogPost, teamMember, form],
    globals: [settings, mainMenu, site],
});
