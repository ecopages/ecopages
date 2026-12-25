/**
 * Image component that returns HTML, for templates that write strings, such as Kita Html.
 * @module @ecopages/image-processor/component/html
 */

import { imageAttributes, type ImageOwnProps, type ImageSource } from '../attributes.ts';

export { imageAttributes, sourceAttributes } from '../attributes.ts';

/** The attributes of an HTML `<img>`, besides those an {@link ImageSource} decides. */
export interface HtmlImageAttributes {
	class?: string;
	crossorigin?: 'anonymous' | 'use-credentials' | '';
	decoding?: 'async' | 'auto' | 'sync';
	dir?: 'auto' | 'ltr' | 'rtl';
	draggable?: boolean | 'true' | 'false';
	elementtiming?: string;
	fetchpriority?: 'auto' | 'high' | 'low';
	hidden?: boolean | 'until-found';
	id?: string;
	inert?: boolean;
	ismap?: boolean;
	itemprop?: string;
	lang?: string;
	loading?: 'eager' | 'lazy';
	part?: string;
	referrerpolicy?: ReferrerPolicy;
	role?: string;
	sizes?: string;
	slot?: string;
	style?: string;
	tabindex?: number | `${number}`;
	title?: string;
	translate?: 'no' | 'yes';
	usemap?: string;
	[attribute: `aria-${string}` | `data-${string}`]: string | number | boolean | undefined;
}

export type EcoImageProps = ImageOwnProps & HtmlImageAttributes & { src: ImageSource };

/** Attributes whose `true` and `false` are words, not the presence of the attribute. */
const WORDED_BOOLEAN = /^(?:aria-|data-|draggable$)/iu;

function escapeAttribute(value: string): string {
	return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

function renderAttribute([name, value]: [string, unknown]): string {
	if (typeof value === 'boolean' && !WORDED_BOOLEAN.test(name)) return value ? ` ${name}` : '';
	return ` ${name}="${escapeAttribute(String(value))}"`;
}

/** An `<img>` for an imported image, as HTML; see {@link imageAttributes}. */
export const EcoImage = ({ src, ...props }: EcoImageProps): string =>
	`<img${Object.entries(imageAttributes(src, props)).map(renderAttribute).join('')}>`;
