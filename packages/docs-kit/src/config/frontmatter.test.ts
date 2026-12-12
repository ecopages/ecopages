import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createDocsFrontmatterSchema, docsFrontmatterSchema, withDocsFrontmatter } from './frontmatter.ts';

const validate = (schema: typeof docsFrontmatterSchema, input: unknown) => schema['~standard'].validate(input);

describe('docsFrontmatterSchema', () => {
	it('keeps the base fields, reads a numeric order string as a number, and drops other keys', async () => {
		expect(await validate(docsFrontmatterSchema, { title: 'Intro', order: '2', llms: false, draft: true })).toEqual(
			{ value: { title: 'Intro', order: 2, llms: false } },
		);
	});

	it('accepts the kit badges by default, and a schema for other badges accepts only those', async () => {
		expect(await validate(docsFrontmatterSchema, { title: 'A', badge: 'experimental' })).toEqual({
			value: { title: 'A', badge: 'experimental' },
		});
		const schema = createDocsFrontmatterSchema(['beta']);
		expect((await validate(schema, { title: 'A', badge: 'experimental' })).issues).toEqual([
			{ message: 'badge must name a badge the site defines: beta.', path: ['badge'] },
		]);
		expect((await validate(createDocsFrontmatterSchema([]), { title: 'A', badge: 'beta' })).issues).toEqual([
			{ message: 'badge names a badge, but the site defines none.', path: ['badge'] },
		]);
	});

	it('names each wrong field', async () => {
		const result = await validate(docsFrontmatterSchema, { title: '', order: 'first', search: 'no' });

		expect(result.issues?.map((issue) => issue.path)).toEqual([['title'], ['order'], ['search']]);
	});
});

describe('withDocsFrontmatter', () => {
	const schema = withDocsFrontmatter(
		z.object({ section: z.enum(['build', 'run']), title: z.string().transform((title) => title.toUpperCase()) }),
	);

	it('adds the site fields to the base fields, and the base fields win', async () => {
		expect(await schema['~standard'].validate({ title: 'Intro', section: 'build' })).toEqual({
			value: { title: 'Intro', section: 'build' },
		});
	});

	it('reports the issues of both schemas together', async () => {
		const result = await schema['~standard'].validate({ section: 'test' });

		expect(result.issues?.map((issue) => issue.path?.[0])).toEqual(['title', 'section', 'title']);
	});
});
