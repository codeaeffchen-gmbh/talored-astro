import { taloredCollections } from '@talored/astro/loader';
import config from '../talored.config';

// Collections: page, blogPost, teamMember (entry ID) and settings (locale as ID).
export const collections = taloredCollections(config);
