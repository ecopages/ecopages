/**
 * Image component that renders as a Solid element.
 * @module @ecopages/image-processor/component/solid
 */

import { createComponent, Dynamic, type JSX } from '@solidjs/web';
import { type EcoImageProps, renderer } from '../image-renderer.ts';

/**
 * EcoImage
 * This component generates the image element based on the provided props as a Solid element
 * @param props {@link EcoImageProps}
 */
export const EcoImage = (props: EcoImageProps): JSX.Element => {
	const attributes = renderer.generateAttributes(props);
	return attributes && createComponent(Dynamic, { component: 'img', ...attributes });
};
