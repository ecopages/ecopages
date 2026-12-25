/**
 * Image component for Ecopages JSX.
 * @module @ecopages/image-processor/component/jsx
 */

import { jsx, type JsxIntrinsicAttributes, type JsxRenderable } from '@ecopages/jsx';
import { imageAttributes, type ImageOwnProps, type ImageSource } from '../attributes.ts';

export { imageAttributes, sourceAttributes } from '../attributes.ts';

export type EcoImageProps = ImageOwnProps &
	Omit<JsxIntrinsicAttributes<HTMLImageElement>, keyof ImageOwnProps | 'children' | 'src' | 'srcset'> & {
		src: ImageSource;
	};

/** An `<img>` for an imported image; see {@link imageAttributes}. */
export const EcoImage = ({ src, ...props }: EcoImageProps): JsxRenderable => jsx('img', imageAttributes(src, props));
