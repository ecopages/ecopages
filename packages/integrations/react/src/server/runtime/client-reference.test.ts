import { describe, expect, it } from 'vitest';
import {
	createClientReference,
	getClientConfig,
	installModuleRequire,
	registerClientModule,
	registerIslands,
} from './client-reference.ts';

const requireModule = (id: string) =>
	(globalThis as unknown as { parcelRequire: (id: string) => Record<string, unknown> }).parcelRequire(id);

describe('client modules', () => {
	installModuleRequire();

	it('are found by their id, with the islands each part registered of one file', () => {
		const Sort = Object.assign(() => null, { config: { dependencies: {} } });
		const Menu = () => null;
		registerIslands('row', { Sort });
		registerIslands('row', { Menu });
		expect(requireModule('row')).toEqual({ Sort, Menu });
		expect(getClientConfig('row', 'Sort')).toBe(Sort.config);
		expect(getClientConfig('row', 'Menu')).toBeUndefined();
		expect(() => requireModule('other')).toThrow(/No client module is registered as "other"/);
	});

	it('are read when a reference renders, since they may not have run when they are registered', () => {
		let Row: (() => null) | undefined;
		const module = {
			get Row() {
				if (!Row) throw new ReferenceError('Row is not defined');
				return Row;
			},
		};
		registerClientModule('cycle', module);
		registerIslands('cycle-island', module);
		Row = () => null;
		expect([requireModule('cycle').Row, requireModule('cycle-island').Row]).toEqual([Row, Row]);
	});

	it('are what an edit made of the file, a client module or one with islands', () => {
		registerClientModule('edited', { Menu: 'module' });
		registerIslands('edited', { Sort: 'island' });
		expect(requireModule('edited')).toEqual({ Sort: 'island' });
		registerClientModule('edited', { Menu: 'module' });
		expect(requireModule('edited')).toMatchObject({ Menu: 'module' });
		expect(requireModule('edited')).not.toHaveProperty('Sort');
	});

	it('are not copied from an ES module without a default, which can have hundreds', () => {
		const library = { Button: () => null };
		registerClientModule('library', library);
		expect(requireModule('library')).toBe(library);
	});

	it('are the same for a CommonJS module that was an ES module, whichever way it was imported', () => {
		const Button = () => null;
		const Panel = () => null;
		registerClientModule('runtime', { default: { __esModule: true, default: Button, Panel } });
		registerClientModule('bundler', { default: Button, Panel });
		expect(requireModule('runtime')).toMatchObject({ default: Button, Panel });
		expect(requireModule('bundler')).toMatchObject({ default: Button, Panel });
	});

	it('hold the parts that hang on the component a CommonJS module is', () => {
		const Item = () => null;
		const Menu = Object.assign(() => null, { Item });
		registerClientModule('compound', { default: Menu });
		expect(requireModule('compound')).toMatchObject({ default: Menu, Item });
	});

	it('are named by a reference that cannot be called', () => {
		const reference = createClientReference<object>('row', 'Sort');
		const { $$id, $$name, $$bundles, $$importMap } = reference as unknown as Record<string, unknown>;
		expect([$$id, $$name, $$bundles, $$importMap]).toEqual(['row', 'Sort', [], null]);
		expect(() => reference({})).toThrow('Sort renders in the browser, not in a server component');
	});
});
