/**
 * Image component for Ecopages JSX.
 * @module @ecopages/image-processor/component/jsx
 */

import { jsx, type JsxIntrinsicAttributes, type JsxRenderable } from '@ecopages/jsx';
import {
	imageAttributes,
	type ImageOwnProps,
	type ImageSource,
	type ImgOnlyAttributes,
	type WithoutGenerated,
} from '../attributes.ts';

export { imageAttributes, sourceAttributes } from '../attributes.ts';

export type EcoImageProps = ImageOwnProps &
	WithoutGenerated<ImgOnlyAttributes & Omit<JsxIntrinsicAttributes<HTMLImageElement>, 'children'>> & {
		src: ImageSource;
	};

/** An `<img>` for an imported image; see {@link imageAttributes}. */
export const EcoImage = ({ src, ...props }: EcoImageProps): JsxRenderable => jsx('img', imageAttributes(src, props));
