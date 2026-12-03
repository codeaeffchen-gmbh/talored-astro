import { defineContentType, f } from '@talored/astro/schema';

export default defineContentType({
    name: 'blogPost',
    label: 'Blog post',
    routable: true,
    path: '/blog/{slug}',
    // <Seo> outputs BlogPosting JSON-LD for posts.
    structuredData: 'BlogPosting',
    fields: {
        date: f.date({ label: 'Date', required: true }),
        excerpt: f.textarea({ label: 'Excerpt' }),
        body: f.richtext({ label: 'Text' }),
        author: f.reference({ label: 'Author', to: ['teamMember'] }),
    },
});
