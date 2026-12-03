import { defineContentType, f } from '@talored/astro/schema';
import contactForm from '../blocks/contact-form/contact-form.schema';
import faq from '../blocks/faq/faq.schema';
import hero from '../blocks/hero/hero.schema';
import richText from '../blocks/rich-text/rich-text.schema';

export default defineContentType({
    name: 'page',
    label: 'Page',
    routable: true,
    // Page tree: URLs include the parent pages (/ueber-uns/team).
    tree: true,
    path: '/{slug}',
    fields: {
        body: f.blocks({ label: 'Content', allowed: [hero, richText, faq, contactForm] }),
    },
});
