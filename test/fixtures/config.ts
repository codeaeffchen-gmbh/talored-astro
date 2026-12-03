import { defineBlock, defineConfig, defineContentType, defineGlobal, f } from '../../src/schema/index.js';

export const hero = defineBlock({
    name: 'hero',
    label: 'Hero',
    fields: {
        headline: f.text({ label: 'Headline', required: true, max: 80 }),
        tagline: f.textarea({ label: 'Tagline' }),
        image: f.asset({ label: 'Image', accept: 'image/*' }),
        background: f.select({
            label: 'Background',
            options: ['peach', 'yellow', 'lime', 'blue', 'lavender'],
            default: 'lavender',
        }),
        buttonText: f.text({ label: 'Button text' }),
        buttonLink: f.link({ label: 'Button link' }),
    },
});

export const richText = defineBlock({
    name: 'richText',
    label: 'Rich text',
    fields: {
        heading: f.text({ label: 'Heading' }),
        body: f.richtext({
            label: 'Text',
            marks: ['bold', 'italic', 'link'],
            nodes: ['paragraph', 'heading:2-3', 'bulletList', 'orderedList'],
        }),
    },
});

export const faq = defineBlock({
    name: 'faq',
    label: 'FAQ',
    fields: {
        heading: f.text({ label: 'Heading' }),
        items: f.list({
            label: 'Questions',
            min: 1,
            fields: {
                question: f.text({ label: 'Question', required: true }),
                answer: f.richtext({ label: 'Answer', marks: ['bold', 'italic', 'link'], nodes: ['paragraph', 'bulletList'] }),
            },
        }),
    },
});

export const page = defineContentType({
    name: 'page',
    label: 'Page',
    routable: true,
    path: '/{slug}',
    fields: {
        body: f.blocks({ label: 'Content', allowed: [hero, richText, faq] }),
    },
});

export const blogPost = defineContentType({
    name: 'blogPost',
    label: 'Blog post',
    routable: true,
    path: '/blog/{slug}',
    fields: {
        date: f.date({ label: 'Date', required: true }),
        excerpt: f.textarea({ label: 'Excerpt' }),
        body: f.richtext({ label: 'Text' }),
        author: f.reference({ label: 'Author', to: ['teamMember'] }),
    },
});

export const teamMember = defineContentType({
    name: 'teamMember',
    label: 'Team member',
    fields: {
        role: f.text({ label: 'Role' }),
        bio: f.textarea({ label: 'Bio' }),
    },
});

export const settings = defineGlobal({
    name: 'settings',
    label: 'Settings',
    fields: {
        companyName: f.text({ label: 'Company name', required: true }),
        phone: f.text({ label: 'Phone' }),
        address: f.textarea({ label: 'Address' }),
        openingHours: f.list({
            label: 'Opening hours',
            fields: {
                day: f.select({ label: 'Day', required: true, options: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] }),
                from: f.text({ label: 'From' }),
                to: f.text({ label: 'To' }),
            },
        }),
    },
});

export default defineConfig({
    contentTypes: [page, blogPost, teamMember],
    globals: [settings],
});
