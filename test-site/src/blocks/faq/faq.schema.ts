import { defineBlock, f } from '@talored/astro/schema';

export default defineBlock({
    name: 'faq',
    label: 'FAQ',
    fields: {
        heading: f.text({ label: 'Heading' }),
        items: f.list({
            label: 'Questions',
            min: 1,
            fields: {
                question: f.text({ label: 'Question', required: true }),
                answer: f.richtext({
                    label: 'Answer',
                    marks: ['bold', 'italic', 'link'],
                    nodes: ['paragraph', 'bulletList'],
                }),
            },
        }),
    },
});
