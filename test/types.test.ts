import { describe, expectTypeOf, it } from 'vitest';
import type { InferBlock, InferEntry, InferGlobal, ResolvedAsset, ResolvedLink, ResolvedReference, RichTextDoc } from '../src/index.js';
import { blogPost, faq, hero, page, settings, teamMember } from './fixtures/config.js';

describe('inferred data types', () => {
    it('makes required and defaulted fields non-null', () => {
        type Hero = InferBlock<typeof hero>;

        expectTypeOf<Hero['_type']>().toEqualTypeOf<'hero'>();
        expectTypeOf<Hero['headline']>().toEqualTypeOf<string>();
        expectTypeOf<Hero['tagline']>().toEqualTypeOf<string | null>();
        expectTypeOf<Hero['background']>().toEqualTypeOf<'peach' | 'yellow' | 'lime' | 'blue' | 'lavender'>();
        expectTypeOf<Hero['buttonLink']>().toEqualTypeOf<ResolvedLink | null>();
        expectTypeOf<Hero['image']>().toEqualTypeOf<ResolvedAsset | null>();
    });

    it('types lists, blocks and rich text', () => {
        type Faq = InferBlock<typeof faq>;
        type Page = InferEntry<typeof page>;

        expectTypeOf<Faq['items'][number]['question']>().toEqualTypeOf<string>();
        expectTypeOf<Faq['items'][number]['answer']>().toEqualTypeOf<RichTextDoc | null>();
        expectTypeOf<Faq['items'][number]['_key']>().toEqualTypeOf<string>();
        expectTypeOf<Page['content']['body'][number]['_type']>().toEqualTypeOf<'hero' | 'richText' | 'faq'>();
        expectTypeOf<Page['url']>().toEqualTypeOf<string>();
        expectTypeOf<Page['type']>().toEqualTypeOf<'page'>();
    });

    it('types references, dates and non-routable URLs', () => {
        type Post = InferEntry<typeof blogPost>;
        type Member = InferEntry<typeof teamMember>;
        type Settings = InferGlobal<typeof settings>;

        expectTypeOf<Post['content']['date']>().toEqualTypeOf<string | null>();
        expectTypeOf<Post['content']['author']>().toEqualTypeOf<ResolvedReference<'teamMember'> | null>();
        expectTypeOf<Member['url']>().toEqualTypeOf<null>();
        expectTypeOf<Settings['content']['companyName']>().toEqualTypeOf<string>();
        expectTypeOf<Settings['content']['openingHours'][number]['day']>().toEqualTypeOf<'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun'>();
    });
});
