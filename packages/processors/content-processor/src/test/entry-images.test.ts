import { path } from '@ecopages/file-system/path';
import { describe, expect, test } from 'vitest';
import { resolveEntryImages, toImportSpecifier } from '../entry-images.ts';

const filePath = path.resolve('/app/src/content/posts/a.mdx');
const entryWith = (fields: Record<string, unknown>) => ({
	entry: { slug: 'a', segments: ['a'], ...fields },
	filePath,
});

describe('resolveEntryImages', () => {
	test('resolves each path from the content file', () => {
		const source = entryWith({ cover: './a.jpg', hero: '../b.jpg', title: './c.jpg' });

		expect(resolveEntryImages(source, ['cover', 'hero'])).toEqual({
			cover: path.resolve('/app/src/content/posts/a.jpg'),
			hero: path.resolve('/app/src/content/b.jpg'),
		});
	});

	test('names no image for a field the entry lacks', () => {
		expect(resolveEntryImages(entryWith({ hero: null }), ['cover', 'hero'])).toEqual({});
	});

	test.each(['plantJpg', '/plant.jpg', 'https://example.com/plant.jpg', 3])(
		'refuses %j, naming the content file and the field',
		(cover) => {
			expect(() => resolveEntryImages(entryWith({ cover }), ['cover'])).toThrow(
				`${filePath}: "cover" is ${JSON.stringify(cover)}, but it must be the path of an image relative to this file`,
			);
		},
	);
});

test('toImportSpecifier gives a relative specifier, also for a file in the same folder', () => {
	expect(toImportSpecifier(path.resolve('/app/.eco'), path.resolve('/app/.eco/a.jpg'))).toBe('./a.jpg');
	expect(toImportSpecifier(path.resolve('/app/.eco'), path.resolve('/app/src/a.jpg'))).toBe('../src/a.jpg');
});
