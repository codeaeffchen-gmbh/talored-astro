import { defineBlock, f } from '@talored/astro/schema';

export default defineBlock({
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
