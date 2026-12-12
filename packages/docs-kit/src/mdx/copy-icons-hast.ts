import type { Element } from 'hast';
import { COPY_ICON_ATTRIBUTES, type CopyIconShape } from '../components/copy-icons.ts';

const CAMEL_CASE_ATTRIBUTE: Record<string, string> = {
	'stroke-width': 'strokeWidth',
	'stroke-linecap': 'strokeLinecap',
	'stroke-linejoin': 'strokeLinejoin',
};

function hastProperties(attributes: Readonly<Record<string, string>>): Element['properties'] {
	return Object.fromEntries(
		Object.entries(attributes).map(([name, value]) => [CAMEL_CASE_ATTRIBUTE[name] ?? name, value]),
	);
}

/** One `data-copy-icon` SVG of a copy button, as hast. */
export function copyIconHast(kind: string, shapes: readonly CopyIconShape[]): Element {
	return {
		type: 'element',
		tagName: 'svg',
		properties: { ...hastProperties(COPY_ICON_ATTRIBUTES), 'data-copy-icon': kind },
		children: shapes.map((shape) => ({
			type: 'element',
			tagName: shape.tag,
			properties: hastProperties(shape.attributes),
			children: [],
		})),
	};
}
