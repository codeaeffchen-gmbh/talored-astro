import type {
    BlockDefinition,
    ContentTypeDefinition,
    Field,
    Fields,
    GlobalDefinition,
    SchemaJson,
    SchemaJsonField,
    SchemaJsonOwner,
    TaloredConfig,
} from './types.js';
import { FORM_FIELD_TYPES } from '../forms/rules.js';
import { FORM_RESERVED_FIELDS } from './form.js';

export const FORMAT_VERSION = 1;

export class SchemaDefinitionError extends Error {
    override name = 'SchemaDefinitionError';
}

/**
 * Serialises a config to the format-version-1 JSON (docs/schema-format.md).
 * Blocks used in `blocks` fields are included automatically. Field order is kept,
 * undefined keys are left out, select options become `{ value, label }`.
 */
export function toSchemaJson(config: TaloredConfig): SchemaJson {
    const blocks = collectBlocks(config);

    validateConfig(config, blocks);

    return {
        formatVersion: FORMAT_VERSION,
        blocks: blocks.map((block) => owner(block)),
        contentTypes: config.contentTypes.map((type) =>
            owner(type, {
                routable: type.routable,
                ...(type.tree ? { tree: true } : {}),
                ...(type.routable || type.path !== undefined
                    ? { path: type.path }
                    : {}),
                // `jsonLd` (a function) stays in the repo; `seo` is added by the CMS.
                structuredData: type.structuredData,
                // The form builder's fields are added by the CMS too.
                form: type.form ? { fieldTypes: [...type.form.fieldTypes] } : undefined,
            }),
        ),
        globals: (config.globals ?? []).map((global) =>
            owner(global, {
                menu: global.menu ? { maxDepth: global.menu.maxDepth } : undefined,
                siteSettings: global.siteSettings ? true : undefined,
            }),
        ),
    };
}

/** Every block of the config: listed ones first, then those found in `blocks` fields. */
export function collectBlocks(config: TaloredConfig): BlockDefinition[] {
    const found = new Map<string, BlockDefinition>();

    const add = (block: BlockDefinition) => {
        const existing = found.get(block.name);

        if (existing && existing !== block) {
            throw new SchemaDefinitionError(
                `Two different blocks are named "${block.name}".`,
            );
        }

        if (!existing) {
            found.set(block.name, block);
            walk(block.fields);
        }
    };

    const walk = (fields: Fields) => {
        for (const field of Object.values(fields)) {
            if (field.type === 'group' || field.type === 'list') {
                walk(field.fields);
            } else if (field.type === 'blocks') {
                for (const allowed of field.allowed ?? []) {
                    if (typeof allowed !== 'string') add(allowed);
                }
            }
        }
    };

    for (const block of config.blocks ?? []) add(block);
    for (const type of config.contentTypes) walk(type.fields);
    for (const global of config.globals ?? []) walk(global.fields);

    return [...found.values()];
}

function owner(
    definition: BlockDefinition | ContentTypeDefinition | GlobalDefinition,
    extra: Partial<SchemaJsonOwner> = {},
): SchemaJsonOwner {
    return clean({
        name: definition.name,
        label: definition.label,
        description: definition.description,
        ...extra,
        fields: fieldsJson(definition.fields),
    }) as unknown as SchemaJsonOwner;
}

function fieldsJson(fields: Fields): Record<string, SchemaJsonField> {
    return Object.fromEntries(
        Object.entries(fields).map(([name, field]) => [name, fieldJson(field)]),
    );
}

function fieldJson(field: Field): SchemaJsonField {
    const json: Record<string, unknown> = { ...field };

    switch (field.type) {
        case 'select':
            json.options = field.options.map((option) =>
                typeof option === 'string'
                    ? { value: option, label: option }
                    : { value: option.value, label: option.label ?? option.value },
            );
            break;
        case 'group':
        case 'list':
            json.fields = fieldsJson(field.fields);
            break;
        case 'blocks':
            if (field.allowed !== undefined) {
                json.allowed = field.allowed.map((block) =>
                    typeof block === 'string' ? block : block.name,
                );
            }
            break;
        case 'richtext':
        case 'reference':
            for (const key of ['marks', 'nodes', 'to'] as const) {
                if (Array.isArray(json[key])) json[key] = [...(json[key] as unknown[])];
            }
            break;
    }

    return clean(json) as SchemaJsonField;
}

function clean(object: Record<string, unknown>): Record<string, unknown> {
    return Object.fromEntries(
        Object.entries(object).filter(([, value]) => value !== undefined),
    );
}

const OWNER_NAME = /^[a-z][a-zA-Z0-9]*$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const STRUCTURED_DATA = ['BlogPosting', 'Article', 'NewsArticle'];
const FIELD_NAME = /^[a-zA-Z][a-zA-Z0-9_]*$/;

/**
 * The checks that are cheap to do locally, so mistakes show up before a push.
 * The CMS validates the full format again.
 */
export function validateConfig(config: TaloredConfig, blocks = collectBlocks(config)): void {
    const problems: string[] = [];
    const collectionNames = new Set<string>();
    const contentTypeNames = new Set(config.contentTypes.map((type) => type.name));
    const blockNames = new Set(blocks.map((block) => block.name));

    const checkFields = (fields: Fields, where: string) => {
        for (const [name, field] of Object.entries(fields)) {
            const at = `${where} field "${name}"`;

            if (!FIELD_NAME.test(name)) problems.push(`${at}: field names must match ${FIELD_NAME}.`);

            if (field.type === 'group' || field.type === 'list') {
                checkFields(field.fields, `${where} > ${name}`);
            } else if (field.type === 'time' && field.default !== undefined && !TIME.test(field.default)) {
                problems.push(`${at}: the default must be a time like "09:30".`);
            } else if (field.type === 'select' && field.options.length === 0) {
                problems.push(`${at}: a select needs at least one option.`);
            } else if (field.type === 'blocks') {
                for (const allowed of field.allowed ?? []) {
                    const blockName = typeof allowed === 'string' ? allowed : allowed.name;

                    if (!blockNames.has(blockName)) problems.push(`${at}: unknown block "${blockName}".`);
                }
            } else if (field.type === 'reference') {
                for (const target of field.to ?? []) {
                    if (!contentTypeNames.has(target)) problems.push(`${at}: unknown content type "${target}".`);
                }
            }
        }
    };

    for (const block of blocks) {
        if (!OWNER_NAME.test(block.name)) problems.push(`Block "${block.name}": names must match ${OWNER_NAME}.`);
        checkFields(block.fields, `Block "${block.name}"`);
    }

    for (const owner of [...config.contentTypes, ...(config.globals ?? [])]) {
        const label = `${owner.kind === 'global' ? 'Global' : 'Content type'} "${owner.name}"`;

        if (!OWNER_NAME.test(owner.name)) problems.push(`${label}: names must match ${OWNER_NAME}.`);
        if (collectionNames.has(owner.name)) {
            problems.push(`${label}: content types and globals share one namespace; the name is used twice.`);
        }
        collectionNames.add(owner.name);

        if (owner.kind === 'contentType' && owner.routable) {
            const path = owner.path ?? '';

            if (!path.startsWith('/') || path.split('{slug}').length !== 2) {
                problems.push(`${label}: a routable type needs a path starting with "/" that contains {slug} once, e.g. "/blog/{slug}".`);
            }
        }

        if (owner.kind === 'contentType' && owner.tree && !owner.routable) {
            problems.push(`${label}: only routable content types can be a page tree (tree: true needs routable: true).`);
        }

        if (owner.kind === 'contentType' && owner.routable && 'seo' in owner.fields) {
            problems.push(`${label}: "seo" is reserved on routable content types; the CMS adds the SEO fields itself (content.seo).`);
        }

        if (owner.kind === 'contentType' && owner.structuredData !== undefined) {
            if (!STRUCTURED_DATA.includes(owner.structuredData)) {
                problems.push(`${label}: structuredData must be one of ${STRUCTURED_DATA.join(', ')}.`);
            } else if (!owner.routable) {
                problems.push(`${label}: structuredData needs a routable content type.`);
            }
        }

        if (owner.kind === 'contentType' && owner.form !== undefined) {
            const types: readonly string[] = Array.isArray(owner.form.fieldTypes) ? owner.form.fieldTypes : [];

            if (owner.routable) problems.push(`${label}: a form type can't be routable; place forms on pages with a block.`);
            if (types.length === 0) problems.push(`${label}: form.fieldTypes needs at least one field type.`);

            for (const type of types) {
                if (!(FORM_FIELD_TYPES as readonly string[]).includes(type)) {
                    problems.push(`${label}: unknown form field type "${type}" (allowed: ${FORM_FIELD_TYPES.join(', ')}).`);
                }
            }

            if (new Set(types).size !== types.length) problems.push(`${label}: form.fieldTypes lists a type twice.`);

            for (const name of FORM_RESERVED_FIELDS) {
                if (name in owner.fields) {
                    problems.push(`${label}: "${name}" is reserved on form types; the CMS adds the form builder's fields itself.`);
                }
            }
        }

        if (owner.kind === 'global' && owner.menu !== undefined) {
            const depth = owner.menu.maxDepth;

            if (!Number.isInteger(depth) || depth < 1 || depth > 4) problems.push(`${label}: menu.maxDepth must be 1, 2, 3 or 4.`);
            if (owner.fields.items?.type !== 'list') problems.push(`${label}: a menu needs an "items" list (use defineMenu()).`);
        }

        checkFields(owner.fields, label);
    }

    const forms = config.contentTypes.filter((type) => type.form !== undefined);

    if (forms.length > 1) {
        problems.push(`Only one content type can be a form type; found ${forms.map((type) => `"${type.name}"`).join(', ')}.`);
    }

    const siteSettings = (config.globals ?? []).filter((global) => global.siteSettings);

    if (siteSettings.length > 1) {
        problems.push(`Only one global can hold the site settings; found ${siteSettings.map((global) => `"${global.name}"`).join(', ')}.`);
    }

    if (problems.length > 0) {
        throw new SchemaDefinitionError(`Invalid Talored schema:\n  - ${problems.join('\n  - ')}`);
    }
}
