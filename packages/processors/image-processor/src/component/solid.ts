/**
 * Image component for Solid.
 * @module @ecopages/image-processor/component/solid
 */

import { Dynamic, type ComponentProps, type JSX } from '@solidjs/web';
import { createComponent, createMemo, merge } from 'solid-js';
import { imageAttributes, type ImageOwnProps, type ImageSource, type WithoutGenerated } from '../attributes.ts';

export { imageAttributes, sourceAttributes } from '../attributes.ts';

export type EcoImageProps = ImageOwnProps &
	WithoutGenerated<Omit<ComponentProps<'img'>, keyof ImageOwnProps | 'children' | 'src' | 'srcset'>> & {
		src: ImageSource;
	};

/** An `<img>` for an imported image, which follows its props; see {@link imageAttributes}. */
export const EcoImage = (props: EcoImageProps): JSX.Element => {
	const attributes = createMemo(() => {
		const { src, ...rest } = props;
		return imageAttributes(src, rest);
	});
	return createComponent(Dynamic, merge(attributes, { component: 'img' as const }));
};
