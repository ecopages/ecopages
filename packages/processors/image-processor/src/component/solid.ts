/**
 * Image component that renders as a Solid element.
 * @module @ecopages/image-processor/component/solid
 */

import { Dynamic, type JSX } from '@solidjs/web';
import { createComponent, createMemo, merge } from 'solid-js';
import { type EcoImageProps, renderer } from '../image-renderer.ts';

/**
 * EcoImage
 * This component generates the image element based on the provided props as a Solid element, and updates the element
 * when they change
 * @param props {@link EcoImageProps}
 */
export const EcoImage = (props: EcoImageProps): JSX.Element => {
	const attributes = createMemo(() => renderer.generateAttributes(props));
	return createComponent(
		Dynamic,
		merge(attributes, {
			get component() {
				return attributes() && 'img';
			},
		}),
	);
};
