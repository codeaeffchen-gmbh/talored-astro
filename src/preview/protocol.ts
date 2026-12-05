/**
 * Messages between a preview build in the CMS editor's iframe and the CMS
 * (click-to-select, phase 2). Both sides send plain objects through
 * `postMessage`, always with `source: 'talored'` and the protocol version.
 *
 * CMS → preview:
 * - `hello`: sent after every load of the iframe. The bridge answers only if the
 *   sender's origin is the CMS the site was built for (its SHA-256 hash is in the build).
 * - `mode`: `select: true` turns click-to-select on (hover outlines, clicks select
 *   blocks instead of following links), `false` lets the page behave normally.
 * - `highlight`: outline the block with this `_key` (`null`: none); `scroll` brings it into view.
 *
 * Preview → CMS:
 * - `ready`: answer to `hello`, with the page path (without the preview base) and
 *   the `_key`s of the blocks on the page.
 * - `select`: a block (and optionally a field inside it, `editable()`) was clicked.
 *   `key` is null for a field outside any block (a field of the entry itself).
 */
export const PROTOCOL_VERSION = 1;

export type EditorMessage =
    | { source: 'talored'; version: number; type: 'hello' }
    | { source: 'talored'; version: number; type: 'mode'; select: boolean }
    | { source: 'talored'; version: number; type: 'highlight'; key: string | null; scroll?: boolean };

export type PreviewMessage =
    | { source: 'talored'; version: number; type: 'ready'; path: string; blocks: string[] }
    | { source: 'talored'; version: number; type: 'select'; key: string | null; field: string | null };

/** A message without the envelope (`source`, `version`), per message type. */
export type Payload<T> = T extends unknown ? Omit<T, 'source' | 'version'> : never;

/** HTML comments around each block in preview builds: `<!--talored:block <key> <type>-->` … `<!--/talored:block-->`. */
export const BLOCK_START = 'talored:block ';
export const BLOCK_END = '/talored:block';
/** Attribute of elements that show one field (`editable('headline')`), relative to the block around them. */
export const FIELD_ATTRIBUTE = 'data-talored-field';

/** Block keys and types as they may appear in a marker comment (no `--`, no `>`). */
export function markerToken(value: unknown): string {
    return String(value ?? '').replace(/[^A-Za-z0-9_.:-]/g, '').replace(/-{2,}/g, '-').slice(0, 100);
}
