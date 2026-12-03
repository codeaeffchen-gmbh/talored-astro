import ContactForm from './contact-form/ContactForm.astro';
import Faq from './faq/Faq.astro';
import Hero from './hero/Hero.astro';
import RichTextBlock from './rich-text/RichTextBlock.astro';

/** Block name (schema) → component, for <Blocks>. */
export const blocks = {
    hero: Hero,
    richText: RichTextBlock,
    faq: Faq,
    contactForm: ContactForm,
};
