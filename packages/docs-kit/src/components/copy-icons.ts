/**
 * The copy and check icons of the code copy button, as data both renderers build from: the rehype plugin as hast and
 * the code tabs as JSX.
 *
 * @remarks
 * `copy-button.css` draws the check by animating `stroke-dashoffset`, which needs the check path to have
 * `pathLength="1"`; keeping the paths here means a change to one renderer cannot break that animation in the other.
 */
export const COPY_ICON_ATTRIBUTES = {
	viewBox: '0 0 24 24',
	width: '16',
	height: '16',
	fill: 'none',
	stroke: 'currentColor',
	'stroke-width': '2',
	'stroke-linecap': 'round',
	'stroke-linejoin': 'round',
	'aria-hidden': 'true',
	focusable: 'false',
} as const;

export const COPY_ICON_SHAPES = {
	copy: [
		{ tag: 'rect', attributes: { x: '9', y: '9', width: '11', height: '11', rx: '2' } },
		{ tag: 'path', attributes: { d: 'M5 15V6a2 2 0 0 1 2-2h9' } },
	],
	check: [{ tag: 'path', attributes: { d: 'M5 12.5l4.5 4.5L19 7.5', pathLength: '1' } }],
} as const;

/** One element of an icon: its tag and attributes. */
export type CopyIconShape = { readonly tag: string; readonly attributes: Readonly<Record<string, string>> };

/** The link icon a heading anchor shows before its copy, in place of `COPY_ICON_SHAPES.copy`. */
export const LINK_ICON_SHAPES = [
	{ tag: 'path', attributes: { d: 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71' } },
	{ tag: 'path', attributes: { d: 'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71' } },
] as const satisfies readonly CopyIconShape[];
