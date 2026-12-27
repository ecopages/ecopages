import { describe, expect, it } from 'vitest';
import { addLazyModuleIds, findLazyCalls } from './lazy-imports.ts';

const specifiers = (code: string) => findLazyCalls('/app/a.tsx', code).map(({ specifier }) => specifier);
const addIds = (code: string) =>
	addLazyModuleIds('/app/a.tsx', code, (specifier, line) => `${specifier ?? 'unreadable'}:${line}`)?.code;

describe('findLazyCalls', () => {
	it.each([
		["const A = lazy(() => import('./a'));"],
		['const A = lazy(() => import(`./a`));'],
		["const A = lazy(async () => import('./a'));"],
		["const A = lazy(() => { return import('./a'); });"],
		["const A = lazy(function () { return import('./a'); }, { export: 'A' });"],
		["function view() { return lazy(() => import('./a')); }"],
	])('reads the specifier of %s', (call) => {
		expect(specifiers(`import { lazy } from 'solid-js';\n${call}`)).toEqual(['./a']);
	});

	it.each([
		["const A = lazy(() => import('./a').then((a) => a));"],
		['const A = lazy(() => import(`./${name}`));'],
		['const A = lazy(load);'],
		["const A = lazy(() => { track(); return import('./a'); });"],
	])('finds %s without a specifier it can read', (call) => {
		expect(specifiers(`import { lazy } from 'solid-js';\n${call}`)).toEqual([undefined]);
	});

	it.each([
		["import { lazy as later } from 'solid-js';\nlater(() => import('./a'));"],
		["import * as Solid from 'solid-js';\nSolid.lazy(() => import('./a'));"],
	])('follows the name the module gives it: %s', (code) => {
		expect(specifiers(code)).toEqual(['./a']);
	});

	it.each([
		["import { lazy } from './lazy';\nlazy(() => import('./a'));"],
		["import { lazy } from 'solid-js';\nfunction run(lazy) { lazy(() => import('./a')); }"],
		["import { createSignal } from 'solid-js';\nthis.lazy(() => import('./a'));"],
	])('leaves a lazy that is not the one of Solid: %s', (code) => {
		expect(specifiers(code)).toEqual([]);
	});
});

describe('addLazyModuleIds', () => {
	it('passes the id as the module URL, the third argument, and keeps the options', () => {
		const code = [
			"import { lazy } from 'solid-js';",
			"const A = lazy(() => import('./a'));",
			"const B = lazy(() => import('./b'), { export: 'B' });",
			'const C = lazy(load);',
		].join('\n');

		expect(addIds(code)).toBe(
			[
				"import { lazy } from 'solid-js';",
				'const A = lazy(() => import(\'./a\'), undefined, "./a:2");',
				"const B = lazy(() => import('./b'), { export: 'B' }, \"./b:3\");",
				'const C = lazy(load, undefined, "unreadable:4");',
			].join('\n'),
		);
	});

	it('leaves a call that names its module itself', () => {
		expect(addIds("import { lazy } from 'solid-js';\nlazy(() => import('./a'), {}, 'own');")).toBeUndefined();
	});
});
