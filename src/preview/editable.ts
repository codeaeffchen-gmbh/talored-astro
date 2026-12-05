// @ts-expect-error Virtual module of the talored() integration (astro.config.mjs).
import data from 'virtual:talored/space';
import { FIELD_ATTRIBUTE } from './protocol.js';

/**
 * Marks the element that shows one field, so a click on it in the CMS preview
 * jumps to that field instead of only to its block (click-to-select, phase 2).
 * The name is relative to the block it is in (`headline`, `items.2.question`),
 * or to the entry's content outside of blocks. Production builds get no attribute.
 *
 * ```astro
 * ---
 * import { editable } from '@talored/astro/preview';
 * ---
 * <h1 {...editable('headline')}>{headline}</h1>
 * ```
 */
export function editable(field: string): Record<string, string> {
    return (data as { preview?: boolean }).preview ? { [FIELD_ATTRIBUTE]: field } : {};
}
