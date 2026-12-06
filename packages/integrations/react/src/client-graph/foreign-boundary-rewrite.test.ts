import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { describe, expect, it } from 'vitest';
import type { EcoBuildPlugin } from '@ecopages/core/integration/build';
import { RolldownBuildAdapter } from '../../../../core/src/build/rolldown/rolldown-build-adapter.ts';
import { assertBuildSucceeded } from '../../../../core/src/build/build-log.ts';
import { createClientGraphBoundaryPlugin, createForeignBoundaryPlugin } from './boundary-plugin.ts';
import { rewriteForeignImports } from './foreign-boundary-rewrite.ts';
import type { ClientGraphBoundaryEntry } from './boundary-plugin.ts';

const entry = (filepath: string): ClientGraphBoundaryEntry => ({ sourceKey: filepath, filepath });

const isForeignFile = (filePath: string) => filePath.endsWith('.lit.tsx');

function createProject() {
	const root = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-foreign-boundary-'))));
	mkdirSync(path.join(root, 'components'));
	writeFileSync(path.join(root, 'components/counter.lit.tsx'), 'export default 1; export const Named = 2;');
	writeFileSync(path.join(root, 'components/button.tsx'), 'export default () => null; export const Other = 1;');
	writeFileSync(path.join(root, 'components/index.ts'), "export { default as Counter } from './counter.lit.tsx';");
	return root;
}

function rewrite(root: string, code: string, file = 'island.tsx') {
	return rewriteForeignImports(code, path.join(root, file), { projectRoot: root, isForeignFile });
}

describe('rewriteForeignImports', () => {
	it('leaves a module that imports no foreign-owned module untouched', () => {
		const root = createProject();
		try {
			const code = [
				"import React from 'react';",
				"import Button, { Other } from './components/button.tsx';",
				"export * from './components/button.tsx';",
				'export default () => React.createElement(Button, null, Other);',
			].join('\n');
			expect(rewrite(root, code)).toBeUndefined();
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it('wraps default, named and aliased imports of a foreign-owned module', () => {
		const root = createProject();
		try {
			const output = rewrite(
				root,
				"import Counter, { Named as Alias } from './components/counter.lit.tsx';\nexport default () => [Counter, Alias];",
			)!;
			expect(output).toContain('@ecopages/react/foreign-boundary');
			expect(output).toMatch(/"default" as (__eco_foreign_\d+), "Named" as (__eco_foreign_\d+)/);
			expect(output).toContain('const Counter = __ecoForeignBoundary(');
			expect(output).toContain('const Alias = __ecoForeignBoundary(');
			expect(output.split('\n').length).toBe(2);
			expect(rewrite(root, output)).toBeUndefined();
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it('wraps a namespace import and keeps type imports out of the value bindings', () => {
		const root = createProject();
		try {
			const output = rewrite(
				root,
				"import * as Lit from './components/counter.lit.tsx';\nimport type { Props } from './components/counter.lit.tsx';\nexport const x = Lit;",
			)!;
			expect(output).toContain('const Lit = __ecoForeignBoundaryNamespace(');
			expect(output).toContain("import type { Props } from './components/counter.lit.tsx'");
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it('wraps the names a barrel re-exports from a foreign-owned module and leaves the barrel alone', () => {
		const root = createProject();
		try {
			writeFileSync(
				path.join(root, 'components/mixed.ts'),
				"export { default as Counter } from './counter.lit.tsx';\nexport { default as Button } from './button.tsx';\nexport * from './index.ts';",
			);
			const output = rewrite(
				root,
				"import { Counter, Button } from './components/mixed.ts';\nexport default [Counter, Button];",
			)!;
			expect(output).toContain('"Button" as Button');
			expect(output).toMatch(/"Counter" as __eco_foreign_0/);
			expect(output).toContain('const Counter = __ecoForeignBoundary(__eco_foreign_0);');
			expect(output).not.toContain('const Button');
			expect(
				rewriteForeignImports(
					readFileSync(path.join(root, 'components/mixed.ts'), 'utf8'),
					path.join(root, 'components/mixed.ts'),
					{ projectRoot: root, isForeignFile },
				),
			).toBeUndefined();
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it('leaves an import of a barrel that re-exports only React-owned modules untouched', () => {
		const root = createProject();
		try {
			writeFileSync(
				path.join(root, 'components/react-barrel.ts'),
				"export { default as Button } from './button.tsx';",
			);
			expect(
				rewrite(root, "import { Button } from './components/react-barrel.ts';\nexport default Button;"),
			).toBeUndefined();
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it('leaves a module whose foreign imports are all inline types untouched', () => {
		const root = createProject();
		try {
			expect(
				rewrite(root, "import { type Props } from './components/counter.lit.tsx';\nexport type X = Props;"),
			).toBeUndefined();
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it('wraps only the bindings the module reads as values', () => {
		const root = createProject();
		try {
			const output = rewrite(
				root,
				"import Counter, { Named, Props } from './components/counter.lit.tsx';\nexport const x: Props = Counter;",
			)!;
			expect(output).toContain('const Counter = __ecoForeignBoundary(');
			expect(output).not.toContain('const Named');
			expect(output).not.toContain('const Props');
			expect(output).toContain('"Named" as Named');
			expect(output).toContain('"Props" as Props');
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it('leaves a module whose foreign imports are never read untouched', () => {
		const root = createProject();
		try {
			expect(
				rewrite(root, "import Counter, * as Lit from './components/counter.lit.tsx';\nexport const x = 1;"),
			).toBeUndefined();
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it('leaves React-only names of a barrel that star-exports a foreign module untouched', () => {
		const root = createProject();
		try {
			writeFileSync(
				path.join(root, 'components/star.ts'),
				"export * from './counter.lit.tsx';\nexport * from './button.tsx';",
			);
			expect(
				rewrite(root, "import { Other } from './components/star.ts';\nexport default Other;"),
			).toBeUndefined();
			writeFileSync(
				path.join(root, 'components/star-default.ts'),
				"export * from './counter.lit.tsx';\nexport { default } from './button.tsx';",
			);
			expect(
				rewrite(root, "import Button from './components/star-default.ts';\nexport default Button;"),
			).toBeUndefined();
			const output = rewrite(root, "import { Named } from './components/star.ts';\nexport default Named;")!;
			expect(output).toContain('const Named = __ecoForeignBoundary(');
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it('lets an explicit export of a barrel win over a star-exported name', () => {
		const root = createProject();
		try {
			writeFileSync(
				path.join(root, 'components/override.ts'),
				"export * from './counter.lit.tsx';\nexport { Named } from './button.tsx';\nexport const Local = 1;",
			);
			expect(
				rewrite(root, "import { Named } from './components/override.ts';\nexport default Named;"),
			).toBeUndefined();
			expect(
				rewrite(root, "import { Local } from './components/override.ts';\nexport default Local;"),
			).toBeUndefined();
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it('wraps the namespace a barrel exports with export * as', () => {
		const root = createProject();
		try {
			writeFileSync(
				path.join(root, 'components/ns.ts'),
				"export * as lit from './counter.lit.tsx';\nexport * as react from './button.tsx';",
			);
			const output = rewrite(root, "import { lit } from './components/ns.ts';\nexport default lit.Named;")!;
			expect(output).toContain('const lit = __ecoForeignBoundaryNamespace(');
			expect(
				rewrite(root, "import { react } from './components/ns.ts';\nexport default react.Other;"),
			).toBeUndefined();
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it('wraps the imports of compiled MDX', () => {
		const root = createProject();
		try {
			const code = [
				"import {jsx as _jsx} from 'react/jsx-runtime';",
				"import Counter from './components/counter.lit.tsx';",
				'export default function MDXContent() { return _jsx(Counter, {}); }',
			].join('\n');
			const output = rewriteForeignImports(code, path.join(root, 'page.mdx'), {
				projectRoot: root,
				isForeignFile,
			})!;
			expect(output).toContain('const Counter = __ecoForeignBoundary(');
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

describe('rewriteForeignImports with stub modules', () => {
	const stub = '"ecopages-react-foreign-stub:components/counter.lit.tsx"';
	const counterModule = (root: string, values: string[] = ['Named'], star = false) => ({
		identities: new Map([
			['default', { id: 'counter', file: 'components/counter.lit.tsx', integration: 'lit' }],
			['Card', { id: 'card', file: 'components/counter.lit.tsx', integration: 'lit' }],
		]),
		values: new Set(values),
		star,
	});
	const rewriteWithStubs = (
		root: string,
		code: string,
		file = 'island.tsx',
		options: { values?: string[]; star?: boolean; watched?: string[] } = {},
	) =>
		rewriteForeignImports(code, path.join(root, file), {
			projectRoot: root,
			isForeignFile,
			foreignModuleOf: (filePath) =>
				filePath === path.join(root, 'components/counter.lit.tsx')
					? counterModule(root, options.values, options.star)
					: undefined,
			watchFile: (watchedFile) => options.watched?.push(watchedFile),
		});

	it('imports the static Components of a foreign file from its stub module and drops unread values', () => {
		const root = createProject();
		try {
			const watched: string[] = [];
			const output = rewriteWithStubs(
				root,
				"import Counter, { Named } from './components/counter.lit.tsx';\nexport default () => Counter;",
				'island.tsx',
				{ watched },
			);
			expect(output).toBe(`import { "default" as Counter } from ${stub};\nexport default () => Counter;`);
			expect(watched).toContain(path.join(root, 'components/counter.lit.tsx'));
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it('imports a read value that is not a static Component from the file, behind the runtime boundary', () => {
		const root = createProject();
		try {
			const output = rewriteWithStubs(
				root,
				"import Counter, { Named } from './components/counter.lit.tsx';\nexport default () => [Counter, Named];",
			)!;
			expect(output).toContain(`import { "default" as Counter } from ${stub};`);
			expect(output).toMatch(
				/import \{ "Named" as (__eco_foreign_\d+) \} from "\.\/components\/counter\.lit\.tsx";/,
			);
			expect(output).toContain('const Named = __ecoForeignBoundary(');
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it('imports a namespace from the stub module when the file exports static Components alone', () => {
		const root = createProject();
		try {
			const code = "import * as Lit from './components/counter.lit.tsx';\nexport default () => Lit;";
			expect(rewriteWithStubs(root, code, 'island.tsx', { values: [] })).toBe(
				`import * as Lit from ${stub};\nexport default () => Lit;`,
			);
			expect(rewriteWithStubs(root, code)).toContain('const Lit = __ecoForeignBoundaryNamespace(');
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it('points the re-exports of a barrel at the stub module and leaves its other re-exports alone', () => {
		const root = createProject();
		try {
			writeFileSync(
				path.join(root, 'components/mixed.ts'),
				"export { default as Counter, Named } from './counter.lit.tsx';\nexport { default as Button } from './button.tsx';",
			);
			const barrel = rewriteWithStubs(
				root,
				readFileSync(path.join(root, 'components/mixed.ts'), 'utf8'),
				'components/mixed.ts',
			);
			expect(barrel).toBe(
				`export { default as Counter } from ${stub}; export { Named as Named } from "./counter.lit.tsx";\nexport { default as Button } from './button.tsx';`,
			);
			const importer = rewriteWithStubs(
				root,
				"import { Counter, Button } from './components/mixed.ts';\nexport default [Counter, Button];",
			)!;
			expect(importer).toMatch(
				/import \{ "Counter" as (__eco_foreign_\d+), "Button" as Button \} from "\.\/components\/mixed\.ts";/,
			);
			expect(importer).not.toContain('counter.lit.tsx');
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("splits export * of a foreign file into the stub module and the file's other values", () => {
		const root = createProject();
		try {
			writeFileSync(path.join(root, 'components/star.ts'), "export * from './counter.lit.tsx';");
			const read = () => readFileSync(path.join(root, 'components/star.ts'), 'utf8');
			expect(rewriteWithStubs(root, read(), 'components/star.ts')).toBe(
				`export { Card } from ${stub}; export { Named } from "./counter.lit.tsx";`,
			);
			expect(rewriteWithStubs(root, read(), 'components/star.ts', { values: [] })).toBe(
				`export { Card } from ${stub};`,
			);
			expect(rewriteWithStubs(root, read(), 'components/star.ts', { values: [], star: true })).toBe(
				`export { Card } from ${stub}; export * from "./counter.lit.tsx";`,
			);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it('does not rewrite a module that already imports a stub module', () => {
		const root = createProject();
		try {
			const once = rewriteWithStubs(root, "export * from './components/counter.lit.tsx';", 'components/star.ts')!;
			expect(rewriteWithStubs(root, once, 'components/star.ts')).toBeUndefined();
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it('imports a Component the MDX attribution imports by absolute path from the stub module', () => {
		const root = createProject();
		try {
			const counter = path.join(root, 'components/counter.lit.tsx');
			const output = rewriteWithStubs(
				root,
				`import __ecoPlainModuleComponent0 from ${JSON.stringify(counter)};\nexport const config = { components: () => [__ecoPlainModuleComponent0] };`,
			);
			expect(output).toContain(`import { "default" as __ecoPlainModuleComponent0 } from ${stub};`);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

describe('rewriteForeignImports module variants', () => {
	const shared = (root: string) => (file: string) => file.startsWith(path.join(root, 'lib'));

	it('imports a shared module that reaches a foreign Component, directly or through another module, as its variant', () => {
		const root = createProject();
		try {
			mkdirSync(path.join(root, 'lib'));
			writeFileSync(
				path.join(root, 'lib/direct.ts'),
				"import Counter from '../components/counter.lit.tsx';\nexport const direct = Counter;",
			);
			writeFileSync(path.join(root, 'lib/outer.ts'), "export { direct } from './direct.ts';");
			writeFileSync(path.join(root, 'lib/plain.ts'), 'export const plain = 1;');
			const output = rewriteForeignImports(
				[
					"import { direct } from './lib/direct.ts';",
					"import { direct as viaOuter } from './lib/outer.ts';",
					"import { plain } from './lib/plain.ts';",
					'export default [direct, viaOuter, plain];',
				].join('\n'),
				path.join(root, 'island.tsx'),
				{ projectRoot: root, isForeignFile, isSharedFile: shared(root) },
			)!;
			expect(output).toContain("'./lib/direct.ts?eco-variant=react-boundary'".replace(/'/g, '"'));
			expect(output).toContain('"./lib/outer.ts?eco-variant=react-boundary"');
			expect(output).toContain("'./lib/plain.ts'");
			expect(output).not.toContain('foreign-boundary');
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it('imports the variant of a shared module whose import also wraps a foreign re-export', () => {
		const root = createProject();
		try {
			mkdirSync(path.join(root, 'lib'));
			writeFileSync(
				path.join(root, 'lib/both.ts'),
				"import Counter from '../components/counter.lit.tsx';\nexport { default as Re } from '../components/counter.lit.tsx';\nexport const own = Counter;",
			);
			const output = rewriteForeignImports(
				"import { Re, own } from './lib/both.ts';\nexport default [Re, own];",
				path.join(root, 'island.tsx'),
				{ projectRoot: root, isForeignFile, isSharedFile: shared(root) },
			)!;
			expect(output).toContain('const Re = __ecoForeignBoundary(');
			expect(output).toContain('"./lib/both.ts?eco-variant=react-boundary"');
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it('keeps the plain id of a module no other graph shares', () => {
		const root = createProject();
		try {
			mkdirSync(path.join(root, 'lib'));
			writeFileSync(
				path.join(root, 'lib/direct.ts'),
				"import Counter from '../components/counter.lit.tsx';\nexport const direct = Counter;",
			);
			expect(
				rewriteForeignImports(
					"import { direct } from './lib/direct.ts';\nexport default direct;",
					path.join(root, 'island.tsx'),
					{
						projectRoot: root,
						isForeignFile,
					},
				),
			).toBeUndefined();
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

describe('createForeignBoundaryPlugin in a build', () => {
	const boundaryModule = path.resolve(
		path.dirname(path.fromFileUrl(import.meta.url)),
		'../hydration/browser/foreign-boundary.ts',
	);
	const resolveBoundaryPlugin: EcoBuildPlugin = {
		name: 'test-resolve-foreign-boundary',
		setup(build) {
			build.onResolve({ filter: /^@ecopages\/react\/foreign-boundary$/ }, () => ({ path: boundaryModule }));
		},
	};

	async function buildIsland(root: string, source: string, withPlugin: boolean): Promise<string> {
		const entry = path.join(root, 'island.tsx');
		writeFileSync(entry, source);
		const result = await new RolldownBuildAdapter().build({
			environment: 'browser',
			entrypoints: { island: entry },
			outdir: path.join(root, withPlugin ? 'dist-with' : 'dist-without'),
			root,
			target: 'browser',
			format: 'esm',
			external: ['react'],
			plugins: [
				resolveBoundaryPlugin,
				...(withPlugin ? [createForeignBoundaryPlugin({ projectRoot: root, isForeignFile })] : []),
			],
		});
		assertBuildSucceeded(result, 'Build failed');
		return readFileSync(result.outputs.find((output) => output.path.endsWith('.js'))!.path, 'utf8');
	}

	it('ships the boundary only to an island that imports a foreign-owned Component', async () => {
		const root = createProject();
		try {
			const foreign = await buildIsland(
				root,
				"import Counter from './components/counter.lit.tsx';\nexport default () => Counter;",
				true,
			);
			expect(foreign).toContain('eco-foreign-subtree');

			const reactOnlySource = "import Button from './components/button.tsx';\nexport default () => Button;";
			const withPlugin = await buildIsland(root, reactOnlySource, true);
			const withoutPlugin = await buildIsland(root, reactOnlySource, false);
			expect(withPlugin).toBe(withoutPlugin);
			expect(withPlugin).not.toContain('eco-foreign-subtree');
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it('builds an island that imports a type without the type keyword and tree-shakes an unused foreign import', async () => {
		const root = createProject();
		try {
			writeFileSync(
				path.join(root, 'components/typed.lit.tsx'),
				'export interface LitProps { a: number }\nexport default 1;',
			);
			const typed = await buildIsland(
				root,
				"import Typed, { LitProps } from './components/typed.lit.tsx';\nexport const props: LitProps = { a: 1 };\nexport default () => Typed;",
				true,
			);
			expect(typed).toContain('eco-foreign-subtree');
			const unused = await buildIsland(
				root,
				"import Counter from './components/counter.lit.tsx';\nexport default () => 1;",
				true,
			);
			expect(unused).not.toContain('eco-foreign-subtree');
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it('gives a module that a React entry and another entry share one compiled form for each', async () => {
		const root = createProject();
		try {
			const island = path.join(root, 'island.tsx');
			const other = path.join(root, 'other-entry.ts');
			writeFileSync(
				path.join(root, 'shared.ts'),
				"import Counter from './components/counter.lit.tsx';\nexport const shared = () => Counter;",
			);
			writeFileSync(
				path.join(root, 'outer.ts'),
				"import { shared } from './shared.ts';\nexport const outer = () => shared();",
			);
			writeFileSync(island, "import { outer } from './outer.ts';\nexport default outer;");
			writeFileSync(other, "import { outer } from './outer.ts';\nconsole.log(outer());");
			const result = await new RolldownBuildAdapter().build({
				environment: 'browser',
				entrypoints: { island, other },
				outdir: path.join(root, 'dist'),
				root,
				target: 'browser',
				format: 'esm',
				external: ['react'],
				plugins: [
					resolveBoundaryPlugin,
					createClientGraphBoundaryPlugin({
						absWorkingDir: root,
						projectRoot: root,
						entrypoint: entry(island),
						groupedEntrypoints: [island].map(entry),
					}),
					createForeignBoundaryPlugin({ projectRoot: root, isForeignFile }),
				],
			});
			assertBuildSucceeded(result, 'Build failed');
			const read = (name: string) => {
				const output = result.outputs.find((item) => path.basename(item.path).startsWith(name));
				return readFileSync(output!.path, 'utf8');
			};
			const all = result.outputs.map((item) => readFileSync(item.path, 'utf8')).join('\n');
			expect(all).toContain('eco-foreign-subtree');
			expect(read('other')).not.toContain('eco-foreign-subtree');
			expect(read('other')).not.toContain('foreignBoundary');
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});
