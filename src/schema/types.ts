/**
 * Field and definition types of the schema format, version 1 (docs/schema-format.md).
 * The helpers in fields.ts produce these objects; json.ts serialises them for the CMS.
 */

export interface BaseFieldOptions {
    label?: string;
    help?: string;
    /** Enforced by the CMS on save only, so old content never breaks a build. */
    required?: boolean;
    /** Previous field name in the same object; the CMS moves the data. */
    renamedFrom?: string;
}

export interface TextOptions extends BaseFieldOptions {
    min?: number;
    max?: number;
    default?: string;
}

export interface NumberOptions extends BaseFieldOptions {
    min?: number;
    max?: number;
    integer?: boolean;
    default?: number;
}

export interface BooleanOptions extends BaseFieldOptions {
    default?: boolean;
}

export interface DateOptions extends BaseFieldOptions {
    /** `YYYY-MM-DD` */
    default?: string;
}

export type SelectOption = string | { value: string; label?: string };

export interface SelectOptions extends BaseFieldOptions {
    options: readonly SelectOption[];
    default?: string;
}

export type RichTextMarkName =
    | 'bold'
    | 'italic'
    | 'underline'
    | 'strike'
    | 'code'
    | 'link'
    | 'subscript'
    | 'superscript';

export type RichTextNodeName =
    | 'paragraph'
    | 'heading'
    | `heading:${number}`
    | `heading:${number}-${number}`
    | 'bulletList'
    | 'orderedList'
    | 'blockquote'
    | 'codeBlock'
    | 'horizontalRule'
    | 'hardBreak'
    | 'image';

export interface RichTextOptions extends BaseFieldOptions {
    marks?: readonly RichTextMarkName[];
    nodes?: readonly RichTextNodeName[];
}

export interface AssetOptions extends BaseFieldOptions {
    accept?: string;
}

export type LinkOptions = BaseFieldOptions;

export type Fields = Record<string, Field>;

export interface GroupOptions<F extends Fields = Fields> extends BaseFieldOptions {
    fields: F;
}

export interface ListOptions<F extends Fields = Fields> extends BaseFieldOptions {
    fields: F;
    min?: number;
    max?: number;
}

export interface BlocksOptions<
    A extends readonly (string | BlockDefinition)[] = readonly (
        | string
        | BlockDefinition
    )[],
> extends BaseFieldOptions {
    /** Block definitions (typed) or block names; omitted = all blocks. */
    allowed?: A;
    min?: number;
    max?: number;
}

export interface ReferenceOptions<
    T extends readonly string[] = readonly string[],
> extends BaseFieldOptions {
    /** Content type names; omitted = all content types. */
    to?: T;
    multiple?: boolean;
}

export type TextField = { type: 'text' } & TextOptions;
export type TextareaField = { type: 'textarea' } & TextOptions;
export type RichTextField = { type: 'richtext' } & RichTextOptions;
export type NumberField = { type: 'number' } & NumberOptions;
export type BooleanField = { type: 'boolean' } & BooleanOptions;
export type DateField = { type: 'date' } & DateOptions;
export type SelectField = { type: 'select' } & SelectOptions;
export type AssetField = { type: 'asset' } & AssetOptions;
export type LinkField = { type: 'link' } & LinkOptions;
export type GroupField = { type: 'group' } & GroupOptions;
export type ListField = { type: 'list' } & ListOptions;
export type BlocksField = { type: 'blocks' } & BlocksOptions;
export type ReferenceField = { type: 'reference' } & ReferenceOptions;

export type Field =
    | TextField
    | TextareaField
    | RichTextField
    | NumberField
    | BooleanField
    | DateField
    | SelectField
    | AssetField
    | LinkField
    | GroupField
    | ListField
    | BlocksField
    | ReferenceField;

export type FieldType = Field['type'];

export interface BlockDefinition<
    N extends string = string,
    F extends Fields = Fields,
> {
    kind: 'block';
    name: N;
    label?: string;
    description?: string;
    fields: F;
}

export interface ContentTypeDefinition<
    N extends string = string,
    F extends Fields = Fields,
    R extends boolean = boolean,
> {
    kind: 'contentType';
    name: N;
    label?: string;
    description?: string;
    routable: R;
    /** Required when routable, e.g. `/{slug}` or `/blog/{slug}`. */
    path?: string;
    /**
     * Entries form a page tree (routable types only): `{slug}` becomes the slugs of
     * the parents and the entry, e.g. `/leistungen/webdesign`. Editors arrange the
     * tree by drag and drop; the CMS computes the URLs.
     */
    tree?: boolean;
    fields: F;
}

export interface GlobalDefinition<
    N extends string = string,
    F extends Fields = Fields,
> {
    kind: 'global';
    name: N;
    label?: string;
    description?: string;
    fields: F;
}

export interface TaloredConfig<
    C extends readonly ContentTypeDefinition[] = readonly ContentTypeDefinition[],
    G extends readonly GlobalDefinition[] = readonly GlobalDefinition[],
> {
    /** Blocks used by `blocks` fields are added automatically; list others here. */
    blocks?: readonly BlockDefinition[];
    contentTypes: C;
    globals?: G;
}

/** The JSON document sent to `POST /v1/schema` (format version 1). */
export interface SchemaJson {
    formatVersion: 1;
    blocks: SchemaJsonOwner[];
    contentTypes: SchemaJsonOwner[];
    globals: SchemaJsonOwner[];
}

export interface SchemaJsonOwner {
    name: string;
    label?: string;
    description?: string;
    routable?: boolean;
    tree?: boolean;
    path?: string;
    fields: Record<string, SchemaJsonField>;
}

export type SchemaJsonField = { type: FieldType } & Record<string, unknown>;
