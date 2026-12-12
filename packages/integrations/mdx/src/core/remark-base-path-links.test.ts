import { describe, expect, it } from 'vitest';
import { parseMdxAst } from './mdx-ast.ts';
import { contentUrlUnderBasePath, remarkBasePathLinks } from './remark-base-path-links.ts';

describe('contentUrlUnderBasePath', () => {
	it.each([
		['/llms.txt', '/handbook/llms.txt'],
		['/docs/intro?tab=a#usage', '/handbook/docs/intro?tab=a#usage'],
		['/', '/handbook/'],
		['/handbook', '/handbook'],
		['/handbook/llms.txt', '/handbook/llms.txt'],
		['/handbook#top', '/handbook#top'],
		['/handbooks/a', '/handbook/handbooks/a'],
		['https://example.com/llms.txt', 'https://example.com/llms.txt'],
		['//cdn.example.com/a.png', '//cdn.example.com/a.png'],
		['#usage', '#usage'],
		['intro', 'intro'],
		['../intro', '../intro'],
		['mailto:team@example.com', 'mailto:team@example.com'],
	])('maps %s to %s under /handbook', (url, expected) => {
		expect(contentUrlUnderBasePath('/handbook', url)).toBe(expected);
	});

	it('returns every URL as written at the origin root', () => {
		expect(contentUrlUnderBasePath('', '/llms.txt')).toBe('/llms.txt');
	});
});

describe('remarkBasePathLinks', () => {
	it('rewrites Markdown links, images, definitions and literal JSX a and img URLs', async () => {
		const source = [
			'[llms.txt](/llms.txt) ![logo](/logo.svg) [ref][r]',
			'',
			'[r]: /ref',
			'',
			'<a href="/about">About</a> <img src="/a.png" /> <Card href="/card" /> <a href={"/computed"}>x</a>',
		].join('\n');
		const tree = await parseMdxAst(source, { remarkPlugins: [[remarkBasePathLinks, { basePath: '/handbook' }]] });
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

		expect(urls).toEqual([
			'/handbook/llms.txt',
			'/handbook/logo.svg',
			'/handbook/ref',
			'/handbook/about',
			'/handbook/a.png',
			'/card',
		]);
	});
});
