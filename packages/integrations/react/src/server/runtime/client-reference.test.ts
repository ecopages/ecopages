import { Component, createElement, memo, type ComponentType } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { installModuleRequire, markClientReference } from './client-reference.ts';

type Reference = { $$id: string; $$name: string };

const requireModule = (id: string) =>
	(globalThis as unknown as { parcelRequire: (id: string) => Record<string, unknown> }).parcelRequire(id);

describe('markClientReference', () => {
	installModuleRequire();

	it('gives app code the function itself, so ordinary React renders it as before', () => {
		const Button = () => null;
		expect(markClientReference(Button, 'm1', 'Button')).toBe(Button);
		expect(markClientReference(Button, 'm1', 'Button')).toBe(Button);
	});

	it('registers the component with a check of its props, and its own name and static members', () => {
		const Button = ({ label }: { label: unknown }) => createElement('b', null, String(label));
		Button.displayName = 'Shown';
		Button.size = 3;
		class Panel extends Component<{ label: unknown }> {
			override render() {
				return createElement('i', null, String(this.props.label));
			}
		}
		markClientReference(Button, 'm4', 'Button');
		markClientReference(Panel, 'm4', 'Panel');
		const registered = requireModule('m4') as { Button: typeof Button; Panel: typeof Panel };

		expect(registered.Button).toBe(requireModule('m4').Button);
		const { name, displayName, size } = registered.Button;
		expect([name, displayName, size]).toEqual(['Button', 'Shown', 3]);
		for (const [component, html] of [
			[registered.Button, '<b>a</b>'],
			[registered.Panel, '<i>a</i>'],
		] as const) {
			const view = component as ComponentType<{ label: unknown }>;
			expect(renderToString(createElement(view, { label: 'a' }))).toBe(html);
			expect(() => renderToString(createElement(view, { label: new Uint8Array([200]) }))).toThrow(
				/got binary data as props\.label/,
			);
		}
	});

	it('wraps a memo component and one another module already marked', () => {
		const Button = markClientReference(() => null, 'library', 'Button');
		const Again = markClientReference(Button, 'm2', 'Again') as unknown as Reference;
		expect(Again).not.toBe(Button);
		expect([Again.$$id, Again.$$name]).toEqual(['m2', 'Again']);
		expect((Button as unknown as Reference).$$id).toBe('library');
		expect(
			typeof markClientReference(
				memo(() => null),
				'm2',
				'Memo',
			),
		).toBe('function');
	});

	it('leaves other exports alone and names a module nobody registered', () => {
		expect(markClientReference(3, 'm3', 'LIMIT')).toBe(3);
		expect(() => requireModule('m3')).toThrow(/No client module is registered as "m3"/);
	});
});
