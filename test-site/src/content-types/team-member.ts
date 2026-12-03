import { defineContentType, f } from '@talored/astro/schema';

export default defineContentType({
    name: 'teamMember',
    label: 'Team member',
    fields: {
        role: f.text({ label: 'Role' }),
        bio: f.textarea({ label: 'Bio' }),
    },
});
