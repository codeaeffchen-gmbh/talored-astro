import { defineGlobal, f } from '@talored/astro/schema';

export default defineGlobal({
    name: 'settings',
    label: 'Settings',
    fields: {
        companyName: f.text({ label: 'Company name', required: true }),
        phone: f.text({ label: 'Phone' }),
        address: f.textarea({ label: 'Address' }),
        openingHours: f.list({
            label: 'Opening hours',
            fields: {
                day: f.select({
                    label: 'Day',
                    required: true,
                    options: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
                }),
                from: f.text({ label: 'From' }),
                to: f.text({ label: 'To' }),
            },
        }),
    },
});
