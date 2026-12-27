import { describe, expect, it } from 'vitest';
import { imageAttributes, sourceAttributes, type ImageProps, type ImageSource } from '../attributes.ts';
import { EcoImage as HtmlImage } from '../component/html.ts';
import * as react from '../component/react.ts';

const photo: ImageSource = Object.freeze({
	src: '/assets/images/1200.webp',
	width: 1200,
	height: 800,
	srcset: '/assets/images/600.webp 600w, /assets/images/1200.webp 1200w',
});

describe('imageAttributes', () => {
	it('loads lazily by default and gives the size of the image', () => {
		expect(imageAttributes(photo, { alt: 'A plant' })).toEqual({
			src: photo.src,
			srcset: photo.srcset,
			sizes: 'auto, 100vw',
			width: 1200,
			height: 800,
			loading: 'lazy',
			decoding: 'async',
			alt: 'A plant',
		});
	});

	it.each([
		['width', { width: 600 }, { width: 600, height: 400 }],
		['height', { height: 400 }, { width: 600, height: 400 }],
		['a width in a string', { width: '600' as const }, { width: '600', height: 400 }],
		['both, whatever the shape of the image', { width: 100, height: 100 }, { width: 100, height: 100 }],
	])('writes both sides from %s', (_case, given, expected) => {
		expect(imageAttributes(photo, { alt: '', ...given })).toMatchObject(expected);
	});

	it('guesses the slot from the width for a browser without automatic sizes', () => {
		expect(imageAttributes(photo, { alt: '', width: 600 }).sizes).toBe('auto, (min-width: 600px) 600px, 100vw');
	});

	it.each([{ priority: true }, { loading: 'eager' }, { loading: null }])(
		'has no automatic sizes for an image that is not lazy, with %o',
		(props) => {
			expect(imageAttributes(photo, { alt: '', ...props }).sizes).toBe('100vw');
		},
	);

	it('loads a priority image first', () => {
		const attributes = imageAttributes(photo, { alt: '', priority: true });

		expect(attributes).toMatchObject({ loading: 'eager', fetchpriority: 'high' });
		expect(attributes).not.toHaveProperty('decoding');
		expect(attributes).not.toHaveProperty('priority');
	});

	it('writes no srcset or sizes for an image with one file', () => {
		const attributes = imageAttributes({ src: '/a.webp', width: 100, height: 50 }, { alt: '' });

		expect(attributes).not.toHaveProperty('srcset');
		expect(attributes).not.toHaveProperty('sizes');
	});

	it('writes each attribute once, as the caller passes it, in any case', () => {
		const attributes = imageAttributes(photo, {
			alt: '',
			priority: true,
			fetchPriority: 'low',
			Sizes: '50vw',
			'DATA-ID': 'one',
			'data-id': 'two',
		});

		expect(attributes).toMatchObject({ fetchpriority: 'low', sizes: '50vw', 'data-id': 'two' });
		const names = Object.keys(attributes).map((name) => name.toLowerCase());
		expect(new Set(names).size).toBe(names.length);
	});

	it('keeps a generated attribute for undefined and leaves it out for null', () => {
		const attributes = imageAttributes(photo, { alt: '', loading: undefined, decoding: null });

		expect(attributes.loading).toBe('lazy');
		expect(attributes).not.toHaveProperty('decoding');
	});

	it.each(['x onerror=alert(1)', 'a>b', 'a"b', "a'b", 'a/b', '', 'a\nb'])('leaves out the name %j', (name) => {
		expect(Object.keys(imageAttributes(photo, { alt: '', [name]: 'x' } as ImageProps))).not.toContain(name);
	});
});

describe('sourceAttributes', () => {
	it('gives a source its files and its shape', () => {
		expect(sourceAttributes(photo)).toEqual({ srcset: photo.srcset, width: 1200, height: 800 });
		expect(sourceAttributes({ src: '/a.webp', width: 10, height: 5 }).srcset).toBe('/a.webp');
	});
});

describe('EcoImage for HTML', () => {
	it('escapes values, keeps an empty alt and leaves unsafe names out', () => {
		const props = { 'x onload=alert(1)': 'y', title: '"<&' };

		const html = HtmlImage({ src: photo, alt: '', class: 'card', ...props });

		expect(html).toContain(' alt=""');
		expect(html).toContain(' class="card"');
		expect(html).toContain(' title="&quot;&lt;&amp;"');
		expect(html).not.toContain('onload');
	});

	it('writes a boolean attribute by its presence, and an ARIA or data one by its word', () => {
		const html = HtmlImage({
			src: photo,
			alt: '',
			hidden: true,
			inert: false,
			'aria-hidden': true,
			'data-on': false,
		});

		expect(html).toMatch(/ hidden[ >]/);
		expect(html).not.toContain('inert');
		expect(html).toContain(' aria-hidden="true"');
		expect(html).toContain(' data-on="false"');
	});
});

describe('the names React gives the attributes', () => {
	it('renames srcset and fetchpriority, and leaves the rest', () => {
		const attributes = react.imageAttributes(photo, { alt: '', priority: true, className: 'card' });

		expect(attributes).toMatchObject({ srcSet: photo.srcset, fetchPriority: 'high', className: 'card' });
		expect(attributes).not.toHaveProperty('srcset');
		expect(attributes).not.toHaveProperty('fetchpriority');
		expect(react.sourceAttributes(photo)).toEqual({ srcSet: photo.srcset, width: 1200, height: 800 });
	});
});
