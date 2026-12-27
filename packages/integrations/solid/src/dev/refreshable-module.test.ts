import { parseModuleSource } from '@ecopages/core/build';
import { describe, expect, it } from 'vitest';
import { exportsOnlyComponents, prepareRefresh } from './refreshable-module.ts';

const FILE = '/app/src/card.tsx';

describe('exportsOnlyComponents', () => {
	it.each([
		['a function', 'export function Card() {}'],
		['an arrow function', 'export const Card = () => null;'],
		['a named default', 'export default function Card() {}'],
		['a local component by name', 'const Card = () => null; export { Card };'],
		['an Eco Component', 'export const Card = eco.component({ render: () => null });'],
		[
			'an Eco Component that renders a local one',
			'const V = () => null; export default eco.component({ render: V });',
		],
		['a component beside types', 'export type A = 1; export interface B {} export function Card() {}'],
	])('accepts %s', (_, code) => {
		expect(exportsOnlyComponents(FILE, code)).toBe(true);
	});

	it.each([
		['a constant', 'export const LABEL = 1; export function Card() {}'],
		['a function that is no component', 'export function createCard() {}'],
		['a component that is named otherwise for the refresh', 'export default () => null;'],
		['an async function', 'export async function Card() {}'],
		[
			'an Eco Component whose render is imported',
			"import { r } from './r'; export const Card = eco.component({ render: r });",
		],
		['a lazy component', "export const Card = lazy(() => import('./card'));"],
		['a component that can change', 'export let Card = () => null;'],
		['another module', "export * from './other';"],
		['a component of another module', "export { Card } from './other';"],
		['components that name each other', 'const A = B; const B = A; export { A };'],
		['types only', 'export type A = 1;'],
		['nothing', 'const Card = () => null;'],
		['code that does not parse', 'export function Card( {'],
	])('refuses %s', (_, code) => {
		expect(exportsOnlyComponents(FILE, code)).toBe(false);
	});
});

describe('prepareRefresh', () => {
	const prepare = (code: string) => prepareRefresh(FILE, code, '@ecopages/solid/refresh').code;

	it('gives each Eco Component of a statement a render the refresh runtime can name', () => {
		const code = prepare(
			'export const A = eco.component({ render: (p) => p.a }), B = eco.component({ render(p) { return p.b; } });',
		);

		expect(code).toContain('const EcoRender_A = (p) => p.a;\nconst EcoRender_B = function (p) { return p.b; };\n');
		expect(code).toContain(
			'export const A = eco.component({ render: (props) => __ecoCreateComponent(EcoRender_A, props) }), ' +
				'B = eco.component({ render: (props) => __ecoCreateComponent(EcoRender_B, props) });',
		);
	});

	it('creates the component a render names', () => {
		expect(prepare('const View = () => null; export const Card = eco.component({ render: View });')).toContain(
			'eco.component({ render: (props) => __ecoCreateComponent(View, props) })',
		);
	});

	it('names the key of a shorthand render', () => {
		const code = prepare('const render = () => null; export const Card = eco.component({ render });');

		expect(parseModuleSource(FILE, code).errors).toEqual([]);
		expect(code).toContain('eco.component({ render: (props) => __ecoCreateComponent(render, props) })');
	});

	it.each([
		['an async method', 'export const Card = eco.component({ async render() {} });'],
		['a generator method', 'export const Card = eco.component({ *render() {} });'],
		['a getter', 'export const Card = eco.component({ get render() { return null; } });'],
		['a quoted key', "export const Card = eco.component({ 'render': () => null });"],
		['a computed key', "export const Card = eco.component({ ['render']: () => null });"],
	])('leaves the render of %s as it is', (_, code) => {
		expect(prepare(code).endsWith(`\n${code}`)).toBe(true);
	});

	it('leaves other declarations as they are', () => {
		const code = 'export function Card() {}\nexport const Other = eco.layout({ render: () => null });';

		expect(prepare(code).endsWith(`\n${code}`)).toBe(true);
	});
});
