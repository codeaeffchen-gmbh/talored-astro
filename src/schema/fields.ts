import type {
    AssetOptions,
    BlockDefinition,
    BlocksOptions,
    BooleanOptions,
    ContentTypeDefinition,
    DateOptions,
    Fields,
    GlobalDefinition,
    GroupOptions,
    LinkOptions,
    ListOptions,
    NumberOptions,
    ReferenceOptions,
    RichTextOptions,
    SelectOptions,
    TaloredConfig,
    TextOptions,
    TimeOptions,
} from './types.js';
import { FORM_FIELD_TYPES, type FormFieldType } from '../forms/rules.js';
import { FORM_RESERVED_FIELDS, type FormFieldsShape } from './form.js';

/* eslint-disable @typescript-eslint/no-empty-object-type */

/**
 * Field helpers. Options are kept as literal types (`const` type parameters), so
 * `required: true`, select options and allowed blocks flow into the data types.
 */
export const f = {
    text: <const O extends TextOptions = {}>(options?: O) =>
        ({ type: 'text', ...options }) as { type: 'text' } & O,
    textarea: <const O extends TextOptions = {}>(options?: O) =>
        ({ type: 'textarea', ...options }) as { type: 'textarea' } & O,
    richtext: <const O extends RichTextOptions = {}>(options?: O) =>
        ({ type: 'richtext', ...options }) as { type: 'richtext' } & O,
    number: <const O extends NumberOptions = {}>(options?: O) =>
        ({ type: 'number', ...options }) as { type: 'number' } & O,
    boolean: <const O extends BooleanOptions = {}>(options?: O) =>
        ({ type: 'boolean', ...options }) as { type: 'boolean' } & O,
    date: <const O extends DateOptions = {}>(options?: O) =>
        ({ type: 'date', ...options }) as { type: 'date' } & O,
    /** `HH:MM` (24 h), e.g. opening hours. */
    time: <const O extends TimeOptions = {}>(options?: O) =>
        ({ type: 'time', ...options }) as { type: 'time' } & O,
    select: <const O extends SelectOptions>(options: O) =>
        ({ type: 'select', ...options }) as { type: 'select' } & O,
    asset: <const O extends AssetOptions = {}>(options?: O) =>
        ({ type: 'asset', ...options }) as { type: 'asset' } & O,
    link: <const O extends LinkOptions = {}>(options?: O) =>
        ({ type: 'link', ...options }) as { type: 'link' } & O,
    group: <const O extends GroupOptions>(options: O) =>
        ({ type: 'group', ...options }) as { type: 'group' } & O,
    list: <const O extends ListOptions>(options: O) =>
        ({ type: 'list', ...options }) as { type: 'list' } & O,
    blocks: <const O extends BlocksOptions = {}>(options?: O) =>
        ({ type: 'blocks', ...options }) as { type: 'blocks' } & O,
    reference: <const O extends ReferenceOptions = {}>(options?: O) =>
        ({ type: 'reference', ...options }) as { type: 'reference' } & O,
};

export function defineBlock<const N extends string, const F extends Fields>(
    definition: Omit<BlockDefinition<N, F>, 'kind'>,
): BlockDefinition<N, F> {
    return { kind: 'block', ...definition };
}

export function defineContentType<
    const N extends string,
    const F extends Fields,
    const R extends boolean = false,
>(
    definition: Omit<ContentTypeDefinition<N, F, R>, 'kind' | 'routable'> & {
        routable?: R;
    },
): ContentTypeDefinition<N, F, R> {
    return {
        kind: 'contentType',
        ...definition,
        routable: (definition.routable ?? false) as R,
    };
}

export function defineGlobal<const N extends string, const F extends Fields>(
    definition: Omit<GlobalDefinition<N, F>, 'kind'>,
): GlobalDefinition<N, F> {
    return { kind: 'global', ...definition };
}

/** The `talored.config.ts` of a site: every content type and global it uses. */
export function defineConfig<
    const C extends readonly ContentTypeDefinition[],
    const G extends readonly GlobalDefinition[] = readonly [],
>(config: TaloredConfig<C, G>): TaloredConfig<C, G> {
    return config;
}

/** How deep a menu may nest: 1 = a flat list. */
export type MenuDepth = 1 | 2 | 3 | 4;

type PreviousDepth = { 1: 1; 2: 1; 3: 2; 4: 3 };

type MenuItemBase = {
    label: { type: 'text'; label: 'Label'; required: true };
    link: { type: 'link'; label: 'Link'; required: true };
};

/** The fields of one menu level: label, link, your extra fields and (above the last level) `children`. */
export type MenuItemFields<D extends MenuDepth, X extends Fields = {}> = MenuItemBase &
    X &
    (D extends 1 ? {} : { children: { type: 'list'; label: 'Subitems'; fields: MenuItemFields<PreviousDepth[D], X> } });

export type MenuFields<D extends MenuDepth, X extends Fields = {}> = {
    items: { type: 'list'; label: 'Items'; fields: MenuItemFields<D, X> };
};

const MENU_RESERVED = ['label', 'link', 'children'];

/**
 * A menu ("Main navigation", "Footer navigation"): a global whose `items` have a
 * label, a link (internal page or URL) and, up to `maxDepth` levels, `children`
 * (docs/schema-format.md, *Menus*). The repo decides which menus exist and how
 * deep they go; editors fill them in the CMS ("Fill from page tree").
 *
 * ```ts
 * export const mainMenu = defineMenu({ name: 'mainMenu', label: 'Main navigation', maxDepth: 2 });
 * ```
 */
export function defineMenu<const N extends string, const D extends MenuDepth = 2, const X extends Fields = {}>(definition: {
    name: N;
    label?: string;
    description?: string;
    /** 1–4 levels. Default 2. */
    maxDepth?: D;
    /** Extra fields of every item (e.g. a `highlight` boolean). */
    itemFields?: X;
}): GlobalDefinition<N, MenuFields<D, X>> {
    const depth = definition.maxDepth ?? 2;

    if (!Number.isInteger(depth) || depth < 1 || depth > 4) {
        throw new Error(`Menu "${definition.name}": maxDepth must be 1, 2, 3 or 4.`);
    }

    for (const name of Object.keys(definition.itemFields ?? {})) {
        if (MENU_RESERVED.includes(name)) {
            throw new Error(`Menu "${definition.name}": "${name}" is a built-in item field; choose another name.`);
        }
    }

    const level = (remaining: number): Fields => ({
        label: f.text({ label: 'Label', required: true }),
        link: f.link({ label: 'Link', required: true }),
        ...definition.itemFields,
        ...(remaining > 1 ? { children: f.list({ label: 'Subitems', fields: level(remaining - 1) }) } : {}),
    });

    return {
        kind: 'global',
        name: definition.name,
        label: definition.label,
        description: definition.description,
        menu: { maxDepth: depth },
        fields: { items: f.list({ label: 'Items', fields: level(depth) }) } as unknown as MenuFields<D, X>,
    };
}

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;

function siteSettingsFields<const B extends readonly string[]>(businessTypes: B) {
    return {
        name: f.text({ label: 'Name', required: true }),
        organizationType: f.select({
            label: 'Type of organisation',
            options: ['Organization', 'LocalBusiness', ...businessTypes] as const,
            default: 'Organization',
        }),
        description: f.textarea({ label: 'Description' }),
        logo: f.asset({ label: 'Logo', accept: 'image/*' }),
        defaultImage: f.asset({ label: 'Default social image', accept: 'image/*', help: 'Shown when a page is shared and has no image of its own.' }),
        phone: f.text({ label: 'Phone' }),
        email: f.text({ label: 'Email' }),
        address: f.group({
            label: 'Address',
            fields: {
                street: f.text({ label: 'Street' }),
                postalCode: f.text({ label: 'Postal code' }),
                city: f.text({ label: 'City' }),
                region: f.text({ label: 'Region' }),
                country: f.text({ label: 'Country', help: 'ISO code, e.g. DE', max: 2 }),
            },
        }),
        geo: f.group({
            label: 'Location',
            fields: {
                latitude: f.number({ label: 'Latitude', min: -90, max: 90 }),
                longitude: f.number({ label: 'Longitude', min: -180, max: 180 }),
            },
        }),
        openingHours: f.list({
            label: 'Opening hours',
            fields: {
                day: f.select({ label: 'Day', required: true, options: WEEKDAYS }),
                opens: f.time({ label: 'Opens', required: true }),
                closes: f.time({ label: 'Closes', required: true }),
            },
        }),
        socialProfiles: f.list({
            label: 'Social profiles',
            fields: { url: f.text({ label: 'URL', required: true }) },
        }),
        priceRange: f.text({ label: 'Price range', help: 'e.g. €€' }),
    };
}

export type SiteSettingsFields<B extends readonly string[] = readonly []> = ReturnType<typeof siteSettingsFields<B>>;

/**
 * The structured site settings `<Seo>` turns into JSON-LD (`Organization` /
 * `LocalBusiness`, `WebSite`): name, address, geo, opening hours, social profiles,
 * logo and the default social image (docs/schema-format.md, *Site settings*).
 * One per site.
 *
 * ```ts
 * export const settings = defineSiteSettings({ businessTypes: ['Bakery'], fields: { claim: f.text() } });
 * ```
 */
export function defineSiteSettings<
    const N extends string = 'settings',
    const B extends readonly string[] = readonly [],
    const X extends Fields = {},
>(
    definition: {
        name?: N;
        label?: string;
        description?: string;
        /** schema.org `LocalBusiness` subtypes editors may pick, e.g. `['Bakery', 'Restaurant']`. */
        businessTypes?: B;
        /** Extra fields after the built-in ones. */
        fields?: X;
    } = {},
): GlobalDefinition<N, SiteSettingsFields<B> & X> {
    const builtIn = siteSettingsFields(definition.businessTypes ?? ([] as unknown as B));
    const name = (definition.name ?? 'settings') as N;

    for (const field of Object.keys(definition.fields ?? {})) {
        if (field in builtIn) {
            throw new Error(`Site settings "${name}": "${field}" is a built-in field; choose another name.`);
        }
    }

    return {
        kind: 'global',
        name,
        label: definition.label ?? 'Site settings',
        description: definition.description,
        siteSettings: true,
        fields: { ...builtIn, ...definition.fields } as SiteSettingsFields<B> & X,
    };
}

/**
 * The form content type (docs/forms.md): clients build contact forms in the CMS
 * from the field types you allow here (all nine by default); the CMS adds the
 * form builder's fields (`fields`, `privacy`, `recipients`, `subject`,
 * `submitLabel`, `successMessage`). Place forms on pages with a block that has a
 * `reference` field to this type and render them with `<TaloredForm>`.
 *
 * ```ts
 * export const form = defineForm({ fieldTypes: ['text', 'email', 'textarea', 'checkbox'] });
 * ```
 */
export function defineForm<
    const N extends string = 'form',
    const X extends Fields = {},
>(
    definition: {
        name?: N;
        label?: string;
        description?: string;
        /** Default: all of text, email, phone, textarea, select, checkbox, radio, date, number. */
        fieldTypes?: readonly FormFieldType[];
        /** Your own fields before the form builder's (e.g. an intro text). */
        fields?: X;
    } = {},
): ContentTypeDefinition<N, X & FormFieldsShape, false> & { form: { fieldTypes: readonly FormFieldType[] } } {
    const name = (definition.name ?? 'form') as N;

    for (const field of Object.keys(definition.fields ?? {})) {
        if ((FORM_RESERVED_FIELDS as readonly string[]).includes(field)) {
            throw new Error(`Form "${name}": "${field}" is a built-in field of forms; choose another name.`);
        }
    }

    return {
        kind: 'contentType',
        name,
        label: definition.label ?? 'Form',
        description: definition.description,
        routable: false,
        form: { fieldTypes: [...(definition.fieldTypes ?? FORM_FIELD_TYPES)] },
        // At runtime only the repo's own fields: the CMS adds the rest (contentFields()).
        fields: { ...definition.fields } as unknown as X & FormFieldsShape,
    };
}
