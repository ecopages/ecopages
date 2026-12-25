import { render } from '@solidjs/web';
import { createComponent, createSignal, flush } from 'solid-js';
import { expect, it, onTestFinished } from 'vitest';
import type { ImageSource } from '../attributes.ts';
import { EcoImage } from '../component/solid.ts';

const image = (name: string): ImageSource => ({
	src: `/${name}.webp`,
	width: 8,
	height: 6,
	srcset: `/${name}-4.webp 4w, /${name}.webp 8w`,
});

it('updates its element when a prop changes, and removes an attribute that is gone', () => {
	const container = document.createElement('div');
	const [name, setName] = createSignal('first');
	const [title, setTitle] = createSignal<string | undefined>('A title');
	const clicks: string[] = [];
	let referenced: HTMLImageElement | undefined;
	onTestFinished(
		render(
			() =>
				createComponent(EcoImage, {
					get src() {
						return image(name());
					},
					get alt() {
						return name();
					},
					get title() {
						return title();
					},
					class: 'card',
					style: { 'object-fit': 'cover' },
					width: 4,
					onClick: () => clicks.push(name()),
					ref: (element: HTMLImageElement) => {
						referenced = element;
					},
				}),
			container,
		),
	);
	const element = container.querySelector('img')!;
	expect(referenced).toBe(element);
	expect(element.getAttribute('src')).toBe('/first.webp');
	expect(element.className).toBe('card');
	expect(element.style.objectFit).toBe('cover');
	expect([element.getAttribute('width'), element.getAttribute('height')]).toEqual(['4', '3']);
	expect(element.getAttribute('loading')).toBe('lazy');

	setName('second');
	setTitle(undefined);
	flush();

	expect(container.querySelector('img')).toBe(element);
	expect(element.getAttribute('src')).toBe('/second.webp');
	expect(element.srcset).toBe('/second-4.webp 4w, /second.webp 8w');
	expect(element.alt).toBe('second');
	expect(element.hasAttribute('title')).toBe(false);

	document.body.append(container);
	onTestFinished(() => container.remove());
	element.click();
	expect(clicks).toEqual(['second']);
});
