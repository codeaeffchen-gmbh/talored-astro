/// <reference lib="dom" />
import { BLOCK_END, BLOCK_START, FIELD_ATTRIBUTE, PROTOCOL_VERSION, type EditorMessage, type Payload, type PreviewMessage } from './protocol.js';

/**
 * Click-to-select for preview builds (phase 2), injected by the `talored()`
 * integration into every page of a preview build, never into production builds.
 *
 * It does nothing until the page runs in a frame and the parent sends `hello`
 * from the CMS origin the site was built for: the build only knows a SHA-256
 * hash of that origin, so the CMS address doesn't end up in the site's files.
 * After that handshake it outlines blocks on hover and, in select mode, turns a
 * click on a block into a `select` message instead of following links. Nothing
 * on the page changes for visitors who open the preview directly.
 *
 * Blocks are found through the comments `<Blocks>` writes around each block in
 * preview builds (no wrapper elements, so the layout is the same as live).
 */
export interface BridgeOptions {
    /** SHA-256 (hex) of the CMS origin, e.g. of `https://app.talored.ai`. */
    originHash: string;
    /** The base the preview is served from (`/_preview`), stripped from paths. */
    base: string;
}

interface BlockRange {
    key: string;
    type: string;
    range: Range;
}

/** Starts the bridge; the returned function removes it again (tests, client-side navigation). */
export function startBridge(options: BridgeOptions): () => void {
    if (typeof window === 'undefined' || window.parent === window) return () => {};

    const controller = new AbortController();
    const signal = controller.signal;
    let editor: string | null = null;
    let selecting = true;
    let blocks: BlockRange[] = [];
    let hovered: BlockRange | null = null;
    let highlighted: string | null = null;

    const hover = overlay('dashed', signal);
    const selected = overlay('solid', signal);
    const byKey = (key: string | null) => blocks.find((block) => block.key === key) ?? null;

    const send = (message: Payload<PreviewMessage>) => {
        if (editor) window.parent.postMessage({ source: 'talored', version: PROTOCOL_VERSION, ...message }, editor);
    };

    const draw = () => {
        place(hover, editor && selecting ? hovered : null);
        place(selected, editor ? byKey(highlighted) : null);
    };

    const setMode = (select: boolean) => {
        selecting = select;
        document.documentElement.toggleAttribute('data-talored-select', select);
        if (!select) hovered = null;
        draw();
    };

    const ready = () => {
        blocks = findBlocks(document);
        send({ type: 'ready', path: pagePath(window.location.pathname, options.base), blocks: blocks.map((block) => block.key) });
        setMode(selecting);
    };

    window.addEventListener(
        'message',
        (event: MessageEvent) => {
            if (event.source !== window.parent || !isEditorMessage(event.data)) return;

            const message = event.data;

            if (editor === null || event.origin !== editor) {
                if (message.type !== 'hello') return;

                void sha256(event.origin).then((hash) => {
                    if (hash !== options.originHash || signal.aborted) return;

                    editor = event.origin;
                    ready();
                });

                return;
            }

            if (message.type === 'hello') {
                ready();
            } else if (message.type === 'mode') {
                setMode(message.select);
            } else if (message.type === 'highlight') {
                highlighted = message.key;
                const block = byKey(message.key);

                if (block && message.scroll) scrollToRange(block.range);
                draw();
            }
        },
        { signal },
    );

    document.addEventListener(
        'mousemove',
        (event) => {
            if (!editor || !selecting) return;

            const block = blockAt(blocks, event.target as Node);

            if (block !== hovered) {
                hovered = block;
                draw();
            }
        },
        { passive: true, signal },
    );

    document.addEventListener(
        'mouseleave',
        () => {
            hovered = null;
            draw();
        },
        { signal },
    );

    // Capture phase: the page's own handlers and links don't see a selecting click.
    document.addEventListener(
        'click',
        (event) => {
            if (!editor || !selecting || event.defaultPrevented) return;

            const target = event.target as Node;
            const block = blockAt(blocks, target);
            const field = fieldAt(target, block);

            if (!block && field === null) return;

            event.preventDefault();
            event.stopPropagation();
            highlighted = block?.key ?? null;
            draw();
            send({ type: 'select', key: block?.key ?? null, field });
        },
        { capture: true, signal },
    );

    for (const type of ['scroll', 'resize'] as const) window.addEventListener(type, draw, { passive: true, capture: true, signal });

    return () => {
        controller.abort();
        hover.remove();
        selected.remove();
        document.documentElement.removeAttribute('data-talored-select');
    };
}

/** Block ranges in document order (parents before the blocks nested in them). */
export function findBlocks(root: Document): BlockRange[] {
    const walker = root.createTreeWalker(root, NodeFilter.SHOW_COMMENT);
    const open: { key: string; type: string; start: Comment }[] = [];
    const found: (BlockRange & { order: number })[] = [];
    let order = 0;

    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = (node as Comment).data.trim();

        if (text.startsWith(BLOCK_START)) {
            const [key = '', type = ''] = text.slice(BLOCK_START.length).trim().split(/\s+/);

            open.push({ key, type, start: node as Comment });
        } else if (text === BLOCK_END) {
            const start = open.pop();

            if (!start || start.key === '') continue;

            const range = root.createRange();
            range.setStartAfter(start.start);
            range.setEndBefore(node);
            found.push({ key: start.key, type: start.type, range, order: order++ });
        }
    }

    // Closed inner-first; sort by where they start so parents come first.
    return found
        .sort((a, b) => a.range.compareBoundaryPoints(Range.START_TO_START, b.range) || b.order - a.order)
        .map(({ key, type, range }) => ({ key, type, range }));
}

/** The innermost block containing a node. */
export function blockAt(blocks: BlockRange[], node: Node | null): BlockRange | null {
    if (!node) return null;

    let match: BlockRange | null = null;

    for (const block of blocks) {
        if (contains(block.range, node)) match = block;
    }

    return match;
}

/** The `editable()` field of the clicked element, if it is inside that block (or outside any block). */
export function fieldAt(node: Node | null, block: BlockRange | null): string | null {
    const element = node instanceof Element ? node : (node?.parentElement ?? null);
    const marked = element?.closest(`[${FIELD_ATTRIBUTE}]`) ?? null;

    if (!marked) return null;
    if (block && !contains(block.range, marked)) return null;

    return marked.getAttribute(FIELD_ATTRIBUTE) || null;
}

/** The page path as the CMS knows it: without the preview base, `index.html` or trailing slash. */
export function pagePath(pathname: string, base: string): string {
    let path = pathname;
    const prefix = base.replace(/\/+$/, '');

    if (prefix && (path === prefix || path.startsWith(`${prefix}/`))) path = path.slice(prefix.length);

    path = path.replace(/\/index\.html$/, '/').replace(/\.html$/, '');
    if (path.length > 1) path = path.replace(/\/+$/, '');

    try {
        path = decodeURI(path);
    } catch {
        // Keep it encoded.
    }

    return path === '' ? '/' : path;
}

function contains(range: Range, node: Node): boolean {
    try {
        return range.intersectsNode(node) && range.comparePoint(node, 0) === 0;
    } catch {
        return false;
    }
}

function isEditorMessage(data: unknown): data is EditorMessage {
    return (
        typeof data === 'object' &&
        data !== null &&
        (data as { source?: unknown }).source === 'talored' &&
        (data as { version?: unknown }).version === PROTOCOL_VERSION &&
        typeof (data as { type?: unknown }).type === 'string'
    );
}

async function sha256(value: string): Promise<string> {
    if (!globalThis.crypto?.subtle) return '';

    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));

    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function overlay(style: 'dashed' | 'solid', signal: AbortSignal): HTMLDivElement {
    const element = document.createElement('div');

    element.setAttribute('aria-hidden', 'true');
    element.dataset.taloredOverlay = style;
    Object.assign(element.style, {
        position: 'fixed',
        pointerEvents: 'none',
        zIndex: '2147483647',
        display: 'none',
        boxSizing: 'border-box',
        border: `2px ${style} #6d4aff`,
        borderRadius: '4px',
        background: style === 'dashed' ? 'rgba(109, 74, 255, 0.06)' : 'transparent',
        transition: 'all 80ms ease-out',
    } satisfies Partial<CSSStyleDeclaration>);

    const attach = () => document.body.appendChild(element);

    if (document.body) attach();
    else document.addEventListener('DOMContentLoaded', attach, { once: true, signal });

    return element;
}

function place(element: HTMLDivElement, block: BlockRange | null): void {
    const rect = block?.range.getBoundingClientRect();

    if (!rect || (rect.width === 0 && rect.height === 0)) {
        element.style.display = 'none';

        return;
    }

    Object.assign(element.style, {
        display: 'block',
        top: `${rect.top - 2}px`,
        left: `${rect.left - 2}px`,
        width: `${rect.width + 4}px`,
        height: `${rect.height + 4}px`,
    });
}

function scrollToRange(range: Range): void {
    const rect = range.getBoundingClientRect();

    if (rect.top >= 0 && rect.bottom <= window.innerHeight) return;

    window.scrollTo({ top: window.scrollY + rect.top - Math.max(24, (window.innerHeight - rect.height) / 3), behavior: 'smooth' });
}
