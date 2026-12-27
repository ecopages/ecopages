import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { describe, expect, it } from 'vitest';
import type { EcoBuildPlugin } from '@ecopages/core/integration/build';
import { RolldownBuildAdapter } from '../../../../core/src/build/rolldown/rolldown-build-adapter.ts';
import { assertBuildSucceeded } from '../../../../core/src/build/build-log.ts';
import { createClientGraphBoundaryPlugin, createForeignBoundaryPlugin } from './boundary-plugin.ts';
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
