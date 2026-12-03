import { defineSiteSettings } from '@talored/astro/schema';

// Structured site settings for JSON-LD (LocalBusiness, WebSite) and the default
// social image. The older free-form `settings` global stays for the footer.
export default defineSiteSettings({ name: 'site', label: 'Site settings (SEO)', businessTypes: ['Bakery'] });
