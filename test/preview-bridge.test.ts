// @vitest-environment happy-dom
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { blockAt, fieldAt, findBlocks, pagePath, startBridge } from '../src/preview/bridge.js';
import { markerToken } from '../src/preview/protocol.js';

const html = `
<header><a id="nav" href="/other">Other</a></header>
<main>
<!--talored:block a1 hero-->
<section id="hero"><h1 id="headline" data-talored-field="headline">Hi</h1><a id="cta" href="/x">Go</a></section>
<!--/talored:block-->
<!--talored:block b2 columns-->
<div id="columns">
  <!--talored:block c3 text--><p id="inner">Inner</p><!--/talored:block-->
  <p id="after">After</p>
</div>
<!--/talored:block-->
<p id="title" data-talored-field="title">Title</p>
</main>`;

const byId = (id: string) => document.getElementById(id)!;

const stops: (() => void)[] = [];

afterEach(() => {
    for (const stop of stops.splice(0)) stop();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
});

describe('preview bridge: finding blocks', () => {
    it('finds blocks between the marker comments, nested ones after their parent', () => {
        document.body.innerHTML = html;
        const blocks = findBlocks(document);

        expect(blocks.map((block) => [block.key, block.type])).toEqual([
            ['a1', 'hero'],
            ['b2', 'columns'],
            ['c3', 'text'],
        ]);
        expect(blockAt(blocks, byId('cta'))?.key).toBe('a1');
        expect(blockAt(blocks, byId('inner').firstChild)?.key).toBe('c3');
        expect(blockAt(blocks, byId('after'))?.key).toBe('b2');
        expect(blockAt(blocks, byId('nav'))).toBeNull();
        expect(blockAt(blocks, byId('title'))).toBeNull();
    });

    it('finds editable fields inside the block, or outside any block', () => {
        document.body.innerHTML = html;
        const blocks = findBlocks(document);

        expect(fieldAt(byId('headline').firstChild, blockAt(blocks, byId('headline')))).toBe('headline');
        expect(fieldAt(byId('cta'), blockAt(blocks, byId('cta')))).toBeNull();
        expect(fieldAt(byId('title'), null)).toBe('title');
    });

    it('keeps marker tokens safe inside comments', () => {
        expect(markerToken('a1b2c3d4')).toBe('a1b2c3d4');
        expect(markerToken('x-->y<script>')).toBe('x-yscript');
        expect(markerToken(undefined)).toBe('');
    });

    it('turns preview paths into CMS paths', () => {
        expect(pagePath('/_preview/', '/_preview')).toBe('/');
        expect(pagePath('/_preview', '/_preview/')).toBe('/');
        expect(pagePath('/_preview/kontakt/', '/_preview')).toBe('/kontakt');
        expect(pagePath('/_preview/en/about/index.html', '/_preview')).toBe('/en/about');
        expect(pagePath('/_preview/b%C3%A4cker.html', '/_preview')).toBe('/bäcker');
        expect(pagePath('/kontakt/', '/')).toBe('/kontakt');
    });
});

describe('preview bridge: talking to the CMS', () => {
    const origin = 'https://cms.example.test';
    const hash = createHash('sha256').update(origin).digest('hex');

    function framed() {
        const parent = { postMessage: vi.fn() };
        vi.spyOn(window, 'parent', 'get').mockReturnValue(parent as unknown as Window);
        document.body.innerHTML = html;

        return parent;
    }

    const hello = (from: string, source: unknown) =>
        window.dispatchEvent(new MessageEvent('message', { data: { source: 'talored', version: 1, type: 'hello' }, origin: from, source: source as Window }));

    const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

    it('answers only the CMS origin it was built for, then turns clicks on blocks into selections', async () => {
        const parent = framed();
        stops.push(startBridge({ originHash: hash, base: '/' }));

        hello('https://evil.example.test', parent);
        await settle();
        expect(parent.postMessage).not.toHaveBeenCalled();

        // Before the handshake a click is an ordinary click.
        const early = new MouseEvent('click', { bubbles: true, cancelable: true });
        byId('cta').dispatchEvent(early);
        expect(early.defaultPrevented).toBe(false);

        hello(origin, parent);
        await settle();
        expect(parent.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'ready', blocks: ['a1', 'b2', 'c3'] }), origin);

        const click = new MouseEvent('click', { bubbles: true, cancelable: true });
        byId('headline').dispatchEvent(click);
        expect(click.defaultPrevented).toBe(true);
        expect(parent.postMessage).toHaveBeenLastCalledWith({ source: 'talored', version: 1, type: 'select', key: 'a1', field: 'headline' }, origin);

        // Links outside blocks keep working.
        const nav = new MouseEvent('click', { bubbles: true, cancelable: true });
        byId('nav').dispatchEvent(nav);
        expect(nav.defaultPrevented).toBe(false);

        // Browse mode: no selecting.
        window.dispatchEvent(new MessageEvent('message', { data: { source: 'talored', version: 1, type: 'mode', select: false }, origin, source: parent as unknown as Window }));
        const browse = new MouseEvent('click', { bubbles: true, cancelable: true });
        byId('cta').dispatchEvent(browse);
        expect(browse.defaultPrevented).toBe(false);
    });

    it('stays off outside a frame', async () => {
        document.body.innerHTML = html;
        stops.push(startBridge({ originHash: hash, base: '/' }));
        hello(origin, window);
        await settle();

        const click = new MouseEvent('click', { bubbles: true, cancelable: true });
        byId('cta').dispatchEvent(click);
        expect(click.defaultPrevented).toBe(false);
    });
});
