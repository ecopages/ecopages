import { render } from '@solidjs/web';
import { createComponent, createSignal, flush } from 'solid-js';
import { expect, it, onTestFinished } from 'vitest';
import { EcoImage } from '../component/solid.ts';
import type { EcoImageProps } from '../image-renderer.ts';

const image = (name: string): EcoImageProps => ({
	attributes: { src: `/${name}.webp`, width: 8, height: 6, sizes: '100vw', srcset: `/${name}.webp 8w` },
	variants: [{ src: `/${name}.webp`, width: 8, height: 6, label: 'only' }],
	cacheKey: name,
	alt: name,
});

it('updates its element when a prop changes, and removes it while the image has no such variant', () => {
	const container = document.createElement('div');
	const [name, setName] = createSignal('first');
	const [variant, setVariant] = createSignal<string>();
	onTestFinished(
		render(
			() =>
				createComponent(EcoImage, {
					get attributes() {
						return image(name()).attributes;
					},
					get variants() {
						return image(name()).variants;
					},
					get alt() {
						return name();
					},
					get staticVariant() {
						return variant();
					},
					cacheKey: 'image',
				}),
			container,
		),
	);
	const element = container.querySelector('img')!;
	expect(element.getAttribute('src')).toBe('/first.webp');

	setName('second');
	flush();

	expect(container.querySelector('img')).toBe(element);
	expect(element.getAttribute('src')).toBe('/second.webp');
	expect(element.srcset).toBe('/second.webp 8w');
	expect(element.alt).toBe('second');

	setVariant('missing');
	flush();
	expect(container.querySelector('img')).toBeNull();
});
