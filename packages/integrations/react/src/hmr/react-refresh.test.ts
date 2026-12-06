import fs from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it } from 'vitest';
import type { EcoBuildPluginBuilder } from '@ecopages/core/integration/build';
import { createReactRefreshPlugin, exportsOnlyComponents, withRefreshUpdate } from './react-refresh.ts';

type TransformCallback = Parameters<EcoBuildPluginBuilder['transform']>[1];

/** Returns the transform the plugin registers for the module at `sourcePath`. */
async function getTransform(sourcePath: string): Promise<TransformCallback> {
	let transform: TransformCallback | undefined;
	await createReactRefreshPlugin(sourcePath).setup({
		transform: (_options: unknown, callback: TransformCallback) => {
			transform = callback;
		},
	} as unknown as EcoBuildPluginBuilder);
	return transform!;
}

async function compile(sourcePath: string, code: string, id = sourcePath): Promise<string | undefined> {
	const result = await (await getTransform(sourcePath))(code, id);
	return typeof result === 'string' ? result : result?.code;
}

const CLICKER = `import { useState } from 'react';
export function Clicker() {
	const [clicks, setClicks] = useState(0);
	return <button onClick={() => setClicks(clicks + 1)}>{clicks}</button>;
}
`;

const tempRoots: string[] = [];

afterEach(() => {
	for (const root of tempRoots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe('createReactRefreshPlugin', () => {
	it('finds its module when the bundler names it by the real path behind a symbolic link', async () => {
		const root = path.fromNative(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-refresh-'))));
		tempRoots.push(root);
		fs.mkdirSync(path.join(root, 'real'));
		fs.writeFileSync(path.join(root, 'real/clicker.tsx'), CLICKER);
		fs.symlinkSync(path.join(root, 'real'), path.join(root, 'linked'), 'dir');

		const code = await compile(path.join(root, 'linked/clicker.tsx'), CLICKER, path.join(root, 'real/clicker.tsx'));

		expect(code).toContain('__ecoRefreshAccept(import.meta.url)');
	});

	it('registers each component and signs its hooks through module-local functions', async () => {
		const code = await compile('/app/src/components/clicker.tsx', CLICKER);

		expect(code).toContain('__ecoRefreshReg(_c, "Clicker")');
		expect(code).toContain('__ecoRefreshSig()');
		expect(code).toContain("from '@ecopages/react/refresh'");
		expect(code).toContain('__ecoRefreshAccept(import.meta.url)');
		expect(code).not.toContain('$RefreshReg$');
		expect(code).not.toContain('$RefreshSig$');
		expect(code).not.toContain('<button');
	});

	it('registers the components of a module that also exports a constant, and nothing else', async () => {
		const code = await compile(
			'/app/src/components/labeled.tsx',
			`export const LABEL = 'Presses';\nexport function Labeled() { return <span>{LABEL}</span>; }\n`,
		);

		expect(code).toContain('__ecoRefreshReg(_c, "Labeled")');
		expect(code).not.toContain('"LABEL"');
	});

	it('registers each top-level eco.component by its binding, and an exported default one as default', async () => {
		const code = await compile(
			'/app/src/components/card.tsx',
			`import { eco } from '@ecopages/core';
import { useState, type ReactNode } from 'react';
export const Card = eco.component<{}, ReactNode>({
	render: () => {
		const [count, setCount] = useState(0);
		return <button onClick={() => setCount(count + 1)}>{count}</button>;
	},
});
const Inner = eco.component({ render: () => <span /> });
export default eco.component({ render: () => <Inner /> });
`,
		);

		expect(code).toContain('__ecoRefreshComponent(import.meta.url, "Card", eco.component({');
		expect(code).toContain('__ecoRefreshRender(import.meta.url, "Card", _s(() => {');
		expect(code).toContain('__ecoRefreshComponent(import.meta.url, "Inner", eco.component({');
		expect(code).toContain('__ecoRefreshComponent(import.meta.url, "default", eco.component({');
	});

	it('keeps each eco.component call, with its options object, for the identity plugin that runs after it', async () => {
		const code = await compile(
			'/app/src/components/card.tsx',
			`import { eco } from '@ecopages/core';\nimport './card.css';\nexport const Card = eco.component({ render: () => <b /> });\n`,
		);

		expect(code).toMatch(/eco\.component\(\{\s*render:/u);
	});

	it('records the render of a shorthand or method render property', async () => {
		const code = await compile(
			'/app/src/components/forms.tsx',
			`import { eco } from '@ecopages/core';
function render() { return <b />; }
export const Short = eco.component({ render });
export const Method = eco.component({ render() { return <i />; } });
`,
		);

		expect(code).toContain('render: __ecoRefreshRender(import.meta.url, "Short", render)');
		expect(code).toMatch(/render: __ecoRefreshRender\(import\.meta\.url, "Method", function render\(\) \{/u);
		expect(code).toContain('__ecoRefreshComponent(import.meta.url, "Method", eco.component({');
	});

	it('leaves an eco.component whose render it cannot find to the Page update', async () => {
		const code = await compile(
			'/app/src/components/spread.tsx',
			`import { eco } from '@ecopages/core';
import { base } from './base';
export const Spread = eco.component({ ...base });
export const Async = eco.component({ async render() { return <b />; } });
`,
		);

		expect(code).not.toContain('__ecoRefreshComponent(');
		expect(code).not.toContain('__ecoRefreshRender(');
	});

	it('leaves other eco factories, and an eco.component inside an expression, to the Page update', async () => {
		const code = await compile(
			'/app/src/components/shell.tsx',
			`import { eco } from '@ecopages/core';
export const Shell = eco.layout({ render: ({ children }) => <main>{children}</main> });
export const kit = { Badge: eco.component({ render: () => <b /> }) };
`,
		);

		expect(code).not.toContain('__ecoRefreshComponent(');
	});

	it('takes the JSX runtime a pragma names', async () => {
		const code = await compile(
			'/app/src/components/preact.tsx',
			`/** @jsxImportSource preact */\nexport function Box() { return <div />; }\n`,
		);

		expect(code).toContain('preact/jsx-dev-runtime');
	});

	it('leaves every module but its own alone', async () => {
		expect(await compile('/app/src/components/clicker.tsx', CLICKER, '/app/src/components/other.tsx')).toBe(
			undefined,
		);
	});

	it('fails the compile of a module with a syntax error', async () => {
		await expect(
			compile('/app/src/components/broken.tsx', 'export function Broken() { return (( }'),
		).rejects.toThrow();
	});
});

describe('withRefreshUpdate', () => {
	const moduleUrl = '/assets/__eco_dev__/components/clicker.js';

	it('sends the update to the module, with the Page update as its fallback', () => {
		const pageUpdate = { type: 'update' as const, path: '/assets/__eco_dev__/pages/index.js', timestamp: 1 };

		expect(withRefreshUpdate(moduleUrl, { type: 'broadcast', events: [pageUpdate] })).toEqual({
			type: 'broadcast',
			events: [{ type: 'update', path: moduleUrl, timestamp: expect.any(Number), fallback: [pageUpdate] }],
		});
	});

	it('leaves an update of the module itself out of the fallback, and the fallback out when nothing is left', () => {
		const action = withRefreshUpdate(moduleUrl, {
			type: 'broadcast',
			events: [{ type: 'update', path: moduleUrl, timestamp: 1 }],
		});

		expect(action.events).toEqual([{ type: 'update', path: moduleUrl, timestamp: expect.any(Number) }]);
		expect(withRefreshUpdate(moduleUrl, { type: 'none' }).events).toEqual([
			{ type: 'update', path: moduleUrl, timestamp: expect.any(Number) },
		]);
	});
});

describe('exportsOnlyComponents', () => {
	const only = (code: string) => exportsOnlyComponents('/app/src/components/module.tsx', code);

	it('accepts a module whose every export is a component React Refresh registers', () => {
		expect(
			only(`import { eco } from '@ecopages/core';
import { forwardRef, memo } from 'react';
const label = 'Votes';
export type CounterProps = { start?: number };
export interface PanelProps { title: string }
export function Clicker() { return <b>{label}</b>; }
export const Counter = eco.component({ render: () => <i /> });
export const Arrow = () => <i />, Expression = function () { return <i />; };
export const Memoized = memo(() => <i />);
export const Forwarded = React.forwardRef((_props, _ref) => <i />);
export const Wrapped = forwardRef(function Wrapped() { return <i />; });
const Local = () => <i />;
export const Nested = withTheme(memo(Local));
export { Local, Local as Renamed };
export type { Other } from './other.ts';
export default eco.component({ render: () => <i /> });
`),
		).toBe(true);
		expect(only(`export default function Card() { return <i />; }`)).toBe(true);
		expect(only(`const Card = () => <i />;\nexport default Card;`)).toBe(true);
		expect(only(`export default memo(() => <i />);`)).toBe(true);
	});

	it('rejects a module that exports anything else, which the server HTML of a page can print', () => {
		for (const code of [
			`export const LABEL = 'Votes';\nexport function Clicker() { return <b />; }`,
			`export const useCount = () => 1;`,
			`export function formatCount() { return ''; }`,
			`export class Store {}`,
			`export let Counter = () => <i />;`,
			`export const Counter = createCounter();`,
			`export const Counter = withConfig({ size: 1 });`,
			`export const { Counter } = components;`,
			`const label = 'Votes';\nexport { label };`,
			`export { Counter } from './counter.tsx';`,
			`export * from './counter.tsx';`,
			`export * as counters from './counter.tsx';`,
			`export default 'Votes';`,
			`const label = 'Votes';\nexport default label;`,
			`export enum Size { Small }`,
			`const A = memo(B);\nconst B = memo(A);\nexport { A };`,
		]) {
			expect(only(code), code).toBe(false);
		}
	});

	it('rejects an anonymous default export, which React Refresh does not register', () => {
		expect(only(`export default function () { return <i />; }`)).toBe(false);
		expect(only(`export default () => <i />;`)).toBe(false);
	});

	it('rejects a module with no value export, whose side effects may reach server HTML', () => {
		expect(only(`registry.add('Votes');`)).toBe(false);
		expect(only(`export type CounterProps = { start?: number };`)).toBe(false);
	});
});
