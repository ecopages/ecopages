import { describe, expect, it } from 'vitest';
import { readRootElement, renderRootElement, type Root } from './root-element.ts';

/** Reads the attributes of an opening tag the way a browser does. */
function parse(open: string): Element {
	const attributes = new Map(
		[...open.matchAll(/ ([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [
			name!,
			value!.replaceAll('&lt;', '<').replaceAll('&quot;', '"').replaceAll('&amp;', '&'),
		]),
	);
	return { getAttribute: (name: string) => attributes.get(name) ?? null } as unknown as Element;
}

describe('root element', () => {
	it('gives the browser back the root the server wrote', () => {
		const root: Root = {
			kind: 'page',
			moduleUrl: '/assets/a.js?x=1&y="2"',
			componentId: 'src/pages/a<b>.tsx#default',
			renderId: 'eco-1-',
			payload: { props: { title: 'Zażółć </script> "quoted" \u{1F600}' }, layouts: [{ nested: [1, null] }] },
		};

		const { open, close } = renderRootElement(root);

		expect(readRootElement(parse(open))).toEqual(root);
		expect(close).toBe('</eco-solid-root>');
	});

	it('names the module of a root with a trigger where nothing loads it', () => {
		const root: Root = {
			kind: 'component',
			moduleUrl: '/a.js',
			componentId: 'a',
			renderId: '1-',
			payload: { props: {} },
		};

		const { open } = renderRootElement(root, { trigger: { 'on:visible': '200px' } });

		expect(parse(open).getAttribute('data-eco-late-root-module')).toBe('/a.js');
		expect(parse(open).getAttribute('data-eco-late-root-trigger')).toBe('{"on:visible":"200px"}');
		expect(parse(open).getAttribute('data-eco-root-module')).toBeNull();
	});
});
