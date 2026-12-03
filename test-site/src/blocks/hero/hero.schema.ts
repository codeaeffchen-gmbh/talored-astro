import { defineBlock, f } from '@talored/astro/schema';

export default defineBlock({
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
