import { describe, expect, it } from 'vitest';
import { routeParams, urlToParams } from '../src/routes.js';

describe('route helpers', () => {
    it('turns URLs into catch-all params', () => {
        expect(urlToParams('/')).toEqual({ slug: undefined });
        expect(urlToParams('/ueber-uns')).toEqual({ slug: 'ueber-uns' });
        expect(urlToParams('/en/about/team/')).toEqual({ slug: 'en/about/team' });
    });

    it('matches URLs against route patterns', () => {
        expect(routeParams('/blog/neues-brot', '/blog/[slug]')).toEqual({ slug: 'neues-brot' });
        expect(routeParams('/en/blog/new-bread', '/blog/[slug]')).toBeNull();
        expect(routeParams('/docs/a/b', '/docs/[...path]')).toEqual({ path: 'a/b' });
        expect(routeParams('/docs', '/docs/[...path]')).toEqual({ path: undefined });
        expect(routeParams('/', '/[...slug]')).toEqual({ slug: undefined });
        expect(routeParams('/blog', '/blog/[slug]')).toBeNull();
    });
});
