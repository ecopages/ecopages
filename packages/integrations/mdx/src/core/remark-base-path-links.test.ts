import { describe, expect, it } from 'vitest';
import { parseMdxAst } from './mdx-ast.ts';
import {
	contentLinkUrl,
	contentUrlUnderBasePath,
	remarkBasePathLinks,
	type BasePathLinksOptions,
} from './remark-base-path-links.ts';

describe('contentUrlUnderBasePath', () => {
	it.each([
		['/docs/intro', '/handbook/docs/intro'],
		['/docs/intro/', '/handbook/docs/intro/'],
		['/handbook/docs/intro', '/handbook/docs/intro'],
		['/handbooks/a', '/handbook/handbooks/a'],
		['https://example.com/a', 'https://example.com/a'],
		['//cdn.example.com/a', '//cdn.example.com/a'],
		['#usage', '#usage'],
	])('puts %s under /handbook as %s, keeping its spelling', (url, expected) => {
		expect(contentUrlUnderBasePath('/handbook', url)).toBe(expected);
	});

	it('returns every URL as written at the origin root', () => {
		expect(contentUrlUnderBasePath('', '/llms.txt')).toBe('/llms.txt');
	});
});

describe('contentLinkUrl', () => {
	it.each([
		['/docs/intro', '/handbook/docs/intro/', '/handbook/docs/intro'],
		['/docs/intro/', '/handbook/docs/intro/', '/handbook/docs/intro'],
		['/docs/intro?tab=a#usage', '/handbook/docs/intro/?tab=a#usage', '/handbook/docs/intro?tab=a#usage'],
		['/', '/handbook/', '/handbook/'],
		['/handbook', '/handbook/', '/handbook/'],
		['/handbook#top', '/handbook/#top', '/handbook/#top'],
		['/handbook/docs/intro', '/handbook/docs/intro/', '/handbook/docs/intro'],
		['/handbooks/a', '/handbook/handbooks/a/', '/handbook/handbooks/a'],
		['/llms.txt', '/handbook/llms.txt', '/handbook/llms.txt'],
		['/docs/intro.md#top', '/handbook/docs/intro.md#top', '/handbook/docs/intro.md#top'],
		['/handbook/llms.txt', '/handbook/llms.txt', '/handbook/llms.txt'],
		['https://example.com/docs/intro', 'https://example.com/docs/intro', 'https://example.com/docs/intro'],
		['//cdn.example.com/a', '//cdn.example.com/a', '//cdn.example.com/a'],
		['#usage', '#usage', '#usage'],
		['intro', 'intro', 'intro'],
		['../intro', '../intro', '../intro'],
		['mailto:team@example.com', 'mailto:team@example.com', 'mailto:team@example.com'],
	])('writes %s as %s (directory) and %s (file) under /handbook', (url, directory, file) => {
		expect(contentLinkUrl({ basePath: '/handbook', pageFormat: 'directory' }, url)).toBe(directory);
		expect(contentLinkUrl({ basePath: '/handbook', pageFormat: 'file' }, url)).toBe(file);
	});

	it.each([
		['/docs/intro', '/docs/intro/', '/docs/intro'],
		['/docs/intro/#a', '/docs/intro/#a', '/docs/intro#a'],
		['/', '/', '/'],
		['/llms.txt', '/llms.txt', '/llms.txt'],
	])('writes %s as %s (directory) and %s (file) at the origin root', (url, directory, file) => {
		expect(contentLinkUrl({ basePath: '', pageFormat: 'directory' }, url)).toBe(directory);
		expect(contentLinkUrl({ basePath: '', pageFormat: 'file' }, url)).toBe(file);
	});

	it('spells a Page link in the directory format when no page format is given', () => {
		expect(contentLinkUrl({ basePath: '/handbook' }, '/docs/intro')).toBe('/handbook/docs/intro/');
	});

	it('keeps the path of an image, which is never a Page', () => {
		const options: BasePathLinksOptions = { basePath: '/handbook', pageFormat: 'directory' };
		expect(contentLinkUrl(options, '/diagram', 'file')).toBe('/handbook/diagram');
		expect(contentLinkUrl({ ...options, basePath: '' }, '/diagram', 'file')).toBe('/diagram');
	});
});

/** Every URL in an MDX tree: node URLs and literal JSX attribute values, in document order. */
function collectUrls(tree: object): string[] {
	const urls: string[] = [];
	const visit = (node: object): void => {
		if ('url' in node && typeof node.url === 'string') urls.push(node.url);
		if ('attributes' in node && Array.isArray(node.attributes)) {
			for (const attribute of node.attributes) {
				if (typeof attribute.value === 'string') urls.push(attribute.value);
			}
		}
		if ('children' in node && Array.isArray(node.children)) node.children.forEach(visit);
	};
	visit(tree);
	return urls;
}

describe('remarkBasePathLinks', () => {
	const source = [
		'[llms.txt](/llms.txt) ![logo](/logo.svg) [ref][r] [intro](/docs/intro#a)',
		'',
		'[r]: /ref',
		'',
		'<a href="/about">About</a> <img src="/a.png" /> <Card href="/card" /> <a href={"/computed"}>x</a>',
	].join('\n');

	it('rewrites Markdown links, images, definitions and literal JSX a and img URLs in the directory format', async () => {
		const tree = await parseMdxAst(source, {
			remarkPlugins: [[remarkBasePathLinks, { basePath: '/handbook', pageFormat: 'directory' }]],
		});

		expect(collectUrls(tree)).toEqual([
			'/handbook/llms.txt',
			'/handbook/logo.svg',
			'/handbook/docs/intro/#a',
			'/handbook/ref/',
			'/handbook/about/',
			'/handbook/a.png',
			'/card',
		]);
	});

	it('keeps the path of a definition an image reference uses, and spells one a link uses as a Page', async () => {
		const tree = await parseMdxAst(
			['![plot][img] [guide][doc]', '', '[img]: /charts/latest', '[doc]: /guide'].join('\n'),
			{
				remarkPlugins: [[remarkBasePathLinks, { basePath: '/repo', pageFormat: 'directory' }]],
			},
		);

		expect(collectUrls(tree)).toEqual(['/repo/charts/latest', '/repo/guide/']);
	});

	it('spells Page links without a trailing slash in the file format, at the origin root', async () => {
		const tree = await parseMdxAst(source, {
			remarkPlugins: [[remarkBasePathLinks, { basePath: '', pageFormat: 'file' }]],
		});

		expect(collectUrls(tree)).toEqual([
			'/llms.txt',
			'/logo.svg',
			'/docs/intro#a',
			'/ref',
			'/about',
			'/a.png',
			'/card',
		]);
	});
});
