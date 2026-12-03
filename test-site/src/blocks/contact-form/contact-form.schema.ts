import { defineBlock, f } from '@talored/astro/schema';
import form from '../../content-types/form';

export default defineBlock({
    name: 'contactForm',
    label: 'Contact form',
    fields: {
        heading: f.text({ label: 'Heading' }),
        form: f.reference({ label: 'Form', to: [form.name], required: true }),
    },
});
