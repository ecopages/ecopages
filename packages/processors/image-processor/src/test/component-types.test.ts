import { createElement } from 'react';
import { jsx } from '@ecopages/jsx';
import type { ComponentProps } from '@solidjs/web';
import { expect, it } from 'vitest';
import type { ImageSource } from '../attributes.ts';
import * as html from '../component/html.ts';
import * as ecopagesJsx from '../component/jsx.ts';
import * as react from '../component/react.ts';
import * as solid from '../component/solid.ts';

const photo: ImageSource = { src: '/a.webp', width: 1200, height: 800, srcset: '/b.webp 600w, /a.webp 1200w' };

it('takes the attributes of an img in each renderer', () => {
	expect(html.EcoImage({ src: photo, alt: '', class: 'card', sizes: '50vw', 'data-id': 1 })).toContain('50vw');
	expect(ecopagesJsx.EcoImage({ src: photo, alt: '', class: 'card', loading: 'eager', 'data-id': 1 })).toBeDefined();
	expect(react.EcoImage({ src: photo, alt: '', className: 'card', fetchPriority: 'low' }).props).toMatchObject({
		className: 'card',
		fetchPriority: 'low',
	});
});

it('gives attributes that fit the img and the source of each renderer', () => {
	expect(createElement('img', react.imageAttributes(photo, { alt: '' })).props.srcSet).toBe(photo.srcset);
	expect(createElement('source', react.sourceAttributes(photo)).props.srcSet).toBe(photo.srcset);
	expect(jsx('img', ecopagesJsx.imageAttributes(photo, { alt: '' }))).toBeDefined();
});

it('fits, by type, the img and the source of Solid', () => {
	const props: solid.EcoImageProps = { src: photo, alt: '', class: 'card', fetchpriority: 'low', 'data-id': 1 };
	const img: ComponentProps<'img'> = solid.imageAttributes(photo, { alt: '' });
	const source: ComponentProps<'source'> = solid.sourceAttributes(photo);

	expect([props.src, img.srcset, source.srcset]).toEqual([photo, photo.srcset, photo.srcset]);
});

it('leaves out, in each renderer, an attribute that is null', () => {
	const withoutGenerated: solid.EcoImageProps = { src: photo, alt: '', loading: null, decoding: null, sizes: null };

	expect(html.EcoImage({ src: photo, alt: '', loading: null, sizes: null })).not.toMatch(/ (?:loading|sizes)=/u);
	expect(ecopagesJsx.EcoImage({ src: photo, alt: '', decoding: null, fetchpriority: null })).toBeDefined();
	expect(react.EcoImage({ src: photo, alt: '', priority: true, fetchPriority: null }).props).not.toHaveProperty(
		'fetchPriority',
	);
	expect(solid.imageAttributes(photo, { ...withoutGenerated })).not.toHaveProperty('loading');
});

it('refuses, by type, an image without alt, a URL as src and a prop that is gone', () => {
	const refused = [
		// @ts-expect-error alt is required
		() => html.EcoImage({ src: photo }),
		// @ts-expect-error alt is required
		() => ecopagesJsx.EcoImage({ src: photo }),
		// @ts-expect-error alt is required
		() => react.EcoImage({ src: photo }),
		// @ts-expect-error alt is required
		() => solid.EcoImage({ src: photo }),
		// @ts-expect-error src is an imported image
		() => solid.EcoImage({ src: '/a.webp', alt: '' }),
		// @ts-expect-error src is an imported image
		() => react.EcoImage({ src: '/a.webp', alt: '' }),
		// @ts-expect-error layout is gone
		() => ecopagesJsx.EcoImage({ src: photo, alt: '', layout: 'fixed' }),
	];

	expect(refused).toHaveLength(7);
});
