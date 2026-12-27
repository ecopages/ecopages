/**
 * Image component for React.
 * @module @ecopages/image-processor/component/react
 */

import { createElement, type ComponentProps, type JSX } from 'react';
import * as html from '../attributes.ts';
import type { ImageOwnProps, ImageProps, ImageSource, WithoutGenerated } from '../attributes.ts';

export type EcoImageProps = ImageOwnProps &
	WithoutGenerated<Omit<ComponentProps<'img'>, keyof ImageOwnProps | 'children' | 'src' | 'srcSet'>> & {
		src: ImageSource;
	};

/** `imageAttributes` of `@ecopages/image-processor/attributes`, by the names React gives the attributes. */
export function imageAttributes(source: ImageSource, props: ImageProps): ComponentProps<'img'> {
	const { srcset: srcSet, fetchpriority: fetchPriority, ...attributes } = html.imageAttributes(source, props);
	return {
		...attributes,
		...(srcSet === undefined ? {} : { srcSet }),
		...(fetchPriority === undefined ? {} : { fetchPriority }),
	};
}

/** `sourceAttributes` of `@ecopages/image-processor/attributes`, by the names React gives the attributes. */
export function sourceAttributes(source: ImageSource): { srcSet: string; width: number; height: number } {
	const { srcset: srcSet, ...size } = html.sourceAttributes(source);
	return { srcSet, ...size };
}

/** An `<img>` for an imported image; see `imageAttributes` of `@ecopages/image-processor/attributes`. */
export const EcoImage = ({ src, ...props }: EcoImageProps): JSX.Element =>
	createElement('img', imageAttributes(src, props));
