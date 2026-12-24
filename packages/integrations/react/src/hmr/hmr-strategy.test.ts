import fs from 'node:fs';
import os from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { path } from '@ecopages/file-system/path';
import { ReactHmrStrategy } from './hmr-strategy.ts';
import { HmrPageMetadataCache } from './page-metadata-cache.ts';
import type { ClientBridgeEvent, DefaultHmrContext } from '@ecopages/core/integration';

function devTransformPageUrl(relativeJsPath: string): string {
	return `/assets/__eco_dev__/pages/${relativeJsPath}`;
}

function createPageMetadataCache(
	overrides: {
		initialOwnedEntrypoints?: string[];
		ownsEntrypoint?: (entrypointPath: string) => boolean;
	} = {},
): HmrPageMetadataCache {
	const cache = new HmrPageMetadataCache();
	for (const entrypointPath of overrides.initialOwnedEntrypoints ?? []) {
		cache.markOwnedEntrypoint(entrypointPath);
	}
	if (overrides.ownsEntrypoint) {
		vi.spyOn(cache, 'ownsEntrypoint').mockImplementation(overrides.ownsEntrypoint);
	}
	return cache;
}

function createImportServerModuleMock(result: {
	config: Record<string, unknown>;
}): DefaultHmrContext['importServerModule'] {
	return vi.fn(
		(async (_filePath: string) => result) as DefaultHmrContext['importServerModule'],
	) as unknown as DefaultHmrContext['importServerModule'];
}

/** The dev transform URL of a module under `/tmp/src`, as the dev server names it. */
function devTransformModuleUrl(filePath: string): string {
	return `/assets/__eco_dev__/${path.relative(path.resolve('/tmp/src'), filePath).replace(/\.[jt]sx?$/, '.js')}`;
}

/** The action of an edit to a component module: an update of the module itself, with the Page update as fallback. */
function refreshAction(filePath: string, fallback?: ClientBridgeEvent[] | ReturnType<typeof expect.arrayContaining>) {
	return {
		type: 'broadcast',
		events: [
			{
				type: 'update',
				path: devTransformModuleUrl(filePath),
				timestamp: expect.any(Number),
				...(fallback ? { fallback } : {}),
			},
		],
	};
}

function createMockContext(overrides: Partial<DefaultHmrContext> = {}): DefaultHmrContext {
	return {
		getWatchedFiles: () => new Map(),
		getRegisteredEntrypoints: () => new Map(),
		getModuleUrl: devTransformModuleUrl,
		getSrcDir: () => path.resolve('/tmp/src'),
		isPageFile: (filePath) => filePath.startsWith(`${path.resolve('/tmp/src/pages')}/`),
		isLayoutFile: (filePath) => filePath.startsWith(`${path.resolve('/tmp/src/layouts')}/`),
		getEntrypointDependencyGraph: () => ({
			supportsSelectiveInvalidation: () => true,
			getDependencyEntrypoints: () => new Set(),
			setEntrypointDependencies: () => {},
			clearEntrypointDependencies: () => {},
			reset: () => {},
		}),
		importServerModule: createImportServerModuleMock({ config: {} }),
		...overrides,
	};
}

function registeredScriptEntrypoints(
	entries: Array<{ sourcePath: string; outputUrl: string }>,
): Map<string, { sourcePath: string; outputPath: string; outputUrl: string; role: 'script' }> {
	return new Map(
		entries.map(({ sourcePath, outputUrl }) => [
			sourcePath,
			{
				sourcePath,
				outputPath: sourcePath,
				outputUrl,
				role: 'script' as const,
			},
		]),
	);
}

function createRegisteredScriptStrategy(options: {
	scriptPath: string;
	outputUrl: string;
	watchedFiles?: Map<string, string>;
	ownsEntrypoint?: (entrypointPath: string) => boolean;
	ownedTemplateExtensions?: string[];
	allTemplateExtensions?: string[];
}): ReactHmrStrategy {
	const { scriptPath, outputUrl, watchedFiles, ownsEntrypoint, ownedTemplateExtensions, allTemplateExtensions } =
		options;

	return new ReactHmrStrategy({
		integrationOf: () => undefined,
		context: createMockContext({
			getWatchedFiles: () => watchedFiles ?? new Map(),
			getRegisteredEntrypoints: () => registeredScriptEntrypoints([{ sourcePath: scriptPath, outputUrl }]),
		}),
		pageMetadataCache: createPageMetadataCache({
			ownsEntrypoint,
		}),
		ownedTemplateExtensions,
		allTemplateExtensions,
	});
}

describe('ReactHmrStrategy', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('claims owned React entrypoints for dev transform plugin selection', () => {
		const pagePath = path.resolve('/tmp/src/pages/index.tsx');
		const strategy = new ReactHmrStrategy({
			integrationOf: () => undefined,
			context: createMockContext(),
			pageMetadataCache: createPageMetadataCache({
				ownsEntrypoint: (entrypointPath) => entrypointPath === pagePath,
			}),
		});

		expect(strategy.ownsDevTransformEntrypoint(pagePath)).toBe(true);
	});

	it('claims page entrypoints for dev transform even before SSR marks them owned', () => {
		const pagePath = path.resolve('/tmp/src/pages/dashboard.tsx');
		const strategy = new ReactHmrStrategy({
			integrationOf: () => undefined,
			context: createMockContext(),
			pageMetadataCache: createPageMetadataCache(),
		});

		expect(strategy.ownsDevTransformEntrypoint(pagePath)).toBe(true);
	});

	it('claims registered script entrypoints that need React transforms', () => {
		const scriptPath = path.resolve('/tmp/src/components/counter.tsx');
		const strategy = createRegisteredScriptStrategy({
			scriptPath,
			outputUrl: '/assets/__eco_dev__/components/counter.js',
			ownedTemplateExtensions: ['.eco.tsx'],
			allTemplateExtensions: ['.eco.tsx', '.tsx'],
		});

		expect(strategy.ownsDevTransformEntrypoint(scriptPath)).toBe(true);
	});

	it('does not claim registered script entrypoints that are not React entrypoints', () => {
		const scriptPath = path.resolve('/tmp/src/layouts/base-layout.ts');
		const strategy = createRegisteredScriptStrategy({
			scriptPath,
			outputUrl: '/assets/__eco_dev__/layouts/base-layout.js',
		});

		expect(strategy.ownsDevTransformEntrypoint(scriptPath)).toBe(false);
	});

	it('claims a module requested in the React boundary variant, whatever its extension', () => {
		const sharedPath = path.resolve('/tmp/src/lib/shared.ts');
		const strategy = new ReactHmrStrategy({
			integrationOf: () => undefined,
			context: createMockContext(),
			pageMetadataCache: createPageMetadataCache(),
		});

		expect(strategy.ownsDevTransformEntrypoint(sharedPath)).toBe(false);
		expect(strategy.ownsDevTransformEntrypoint(sharedPath, 'react-boundary')).toBe(true);
	});

	it('process returns none when no entrypoints are registered yet', async () => {
		const pagePath = path.resolve('/tmp/src/pages/index.tsx');
		const strategy = new ReactHmrStrategy({
			integrationOf: () => undefined,
			context: createMockContext(),
			pageMetadataCache: createPageMetadataCache({
				ownsEntrypoint: (entrypointPath) => entrypointPath === pagePath,
			}),
		});

		await expect(strategy.process(pagePath)).resolves.toEqual({ type: 'none' });
	});

	it('matches route templates only when their configured extension is owned by React', () => {
		const watchedFiles = new Map<string, string>([
			[path.resolve('/tmp/src/pages/react-lab.tsx'), '/assets/__eco_dev__/pages/react-lab.js'],
		]);
		const strategy = new ReactHmrStrategy({
			integrationOf: () => undefined,
			context: createMockContext({
				getWatchedFiles: () => watchedFiles,
			}),
			pageMetadataCache: createPageMetadataCache({
				ownsEntrypoint: (entrypointPath) => entrypointPath === path.resolve('/tmp/src/pages/react-lab.tsx'),
			}),
			ownedTemplateExtensions: ['.tsx', '.react.tsx'],
			allTemplateExtensions: ['.tsx', '.react.tsx', '.kita.tsx', '.lit.tsx'],
		});

		expect(strategy.matches(path.resolve('/tmp/src/pages/index.kita.tsx'))).toBe(false);
		expect(strategy.matches(path.resolve('/tmp/src/layouts/base-layout.lit.tsx'))).toBe(false);
		expect(strategy.matches(path.resolve('/tmp/src/pages/react-lab.tsx'))).toBe(true);
		expect(strategy.matches(path.resolve('/tmp/src/pages/react-lab.react.tsx'))).toBe(true);
		expect(strategy.matches(path.resolve('/tmp/src/components/widget.tsx'))).toBe(true);
		expect(strategy.matches(path.resolve('/tmp/src/components/widget.kita.tsx'))).toBe(false);
		expect(strategy.matches(path.resolve('/tmp/src/views/explicit-team-view.kita.tsx'))).toBe(false);
	});

	describe('Page and Layout identity', () => {
		const shell = path.resolve('/tmp/src/shells/app-shell.tsx');
		const unreferenced = path.resolve('/tmp/src/layouts/utils.tsx');
		const layoutUpdate = { type: 'broadcast', events: [{ type: 'layout-update' }] };
		const pageEntrypoint = path.resolve('/tmp/src/pages/index.tsx');

		const createStrategy = (overrides: Partial<DefaultHmrContext>) => {
			const pageMetadataCache = new HmrPageMetadataCache();
			pageMetadataCache.markOwnedEntrypoint(pageEntrypoint);
			return new ReactHmrStrategy({
				integrationOf: () => undefined,
				context: createMockContext({
					getWatchedFiles: () => new Map([[pageEntrypoint, devTransformPageUrl('index.js')]]),
					isPageFile: (filePath) => filePath === pageEntrypoint,
					isLayoutFile: (filePath) => filePath === shell,
					...overrides,
				}),
				pageMetadataCache,
			});
		};

		it('takes the layout path for a module a Page references as a Layout, wherever it lives', async () => {
			await expect(createStrategy({}).process(shell)).resolves.toEqual(layoutUpdate);
		});

		it('does not take the layout path for a file in a layouts folder that no Page references', async () => {
			await expect(createStrategy({}).process(unreferenced)).resolves.not.toEqual(layoutUpdate);
		});

		it('compiles a component with React Refresh, but not under a production NODE_ENV, where it cannot run', async () => {
			const strategy = createStrategy({});
			const component = path.resolve('/tmp/src/components/clicker.tsx');
			const pluginNames = async () =>
				(await strategy.createDevTransformPlugins(component)).map((plugin) => plugin.name);

			expect(await pluginNames()).toContain('ecopages-react-refresh');
			vi.stubEnv('NODE_ENV', 'production');
			try {
				expect(await pluginNames()).not.toContain('ecopages-react-refresh');
			} finally {
				vi.unstubAllEnvs();
			}
		});

		it('compiles a component with React Refresh, but not a Page or a Layout, which take the Page update', async () => {
			const strategy = createStrategy({});
			const pluginNames = async (sourcePath: string) =>
				(await strategy.createDevTransformPlugins(sourcePath)).map((plugin) => plugin.name);

			expect(await pluginNames(path.resolve('/tmp/src/components/clicker.tsx'))).toContain(
				'ecopages-react-refresh',
			);
			expect(await pluginNames(pageEntrypoint)).not.toContain('ecopages-react-refresh');
			expect(await pluginNames(shell)).not.toContain('ecopages-react-refresh');
		});

		it('applies an edit in place on a page another Integration renders only to a component-only refresh candidate', () => {
			const root = path.fromNative(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-foreign-'))));
			try {
				const write = (name: string, code: string) => {
					const filePath = path.join(root, name);
					fs.writeFileSync(filePath, code);
					return filePath;
				};
				const counter = write('counter.tsx', 'export function Counter() { return <b />; }');
				const labeled = write(
					'labeled.tsx',
					"export const LABEL = 'Votes';\nexport function Counter() { return <b />; }",
				);
				const page = write('page.tsx', 'export default function Page() { return <b />; }');
				const strategy = createStrategy({ isPageFile: (filePath) => filePath === page });

				expect(strategy.appliesInPlaceOnForeignPages(counter)).toBe(true);
				expect(strategy.appliesInPlaceOnForeignPages(labeled)).toBe(false);
				expect(strategy.appliesInPlaceOnForeignPages(page)).toBe(false);
				vi.stubEnv('NODE_ENV', 'production');
				try {
					expect(strategy.appliesInPlaceOnForeignPages(counter)).toBe(false);
				} finally {
					vi.unstubAllEnvs();
				}
			} finally {
				fs.rmSync(root, { recursive: true, force: true });
			}
		});

		it('does not treat a file in a pages folder as a Page unless the Route Registry holds it', async () => {
			const importServerModule = createImportServerModuleMock({ config: {} });
			const strategy = createStrategy({ importServerModule });

			await strategy.createDevTransformPlugins(path.resolve('/tmp/src/pages/_card.tsx'));

			expect(importServerModule).not.toHaveBeenCalled();
		});
	});

	it.each([
		{
			label: 'without watch ownership',
			ownsEntrypoint: () => false,
			watchedFiles: undefined as Map<string, string> | undefined,
		},
		{
			label: 'with watch ownership',
			ownsEntrypoint: (entrypointPath: string) =>
				entrypointPath === path.resolve('/tmp/src/components/radiant-counter.tsx'),
			watchedFiles: new Map([
				[
					path.resolve('/tmp/src/components/radiant-counter.tsx'),
					'/assets/__eco_dev__/components/radiant-counter.js',
				],
			]),
		},
	])('defers registered script entrypoints to JsHmrStrategy ($label)', ({ ownsEntrypoint, watchedFiles }) => {
		const scriptPath = path.resolve('/tmp/src/components/radiant-counter.tsx');
		const strategy = createRegisteredScriptStrategy({
			scriptPath,
			outputUrl: '/assets/__eco_dev__/components/radiant-counter.js',
			watchedFiles,
			ownsEntrypoint,
		});

		expect(strategy.matches(scriptPath)).toBe(false);
	});

	it('process only broadcasts the changed watched entrypoint update', async () => {
		const changedEntrypoint = path.resolve('/tmp/src/pages/react-lab.react.tsx');
		const otherEntrypoint = path.resolve('/tmp/src/pages/react-content.mdx');
		const watchedFiles = new Map<string, string>([
			[changedEntrypoint, '/assets/__eco_dev__/pages/react-lab.react.js'],
			[otherEntrypoint, '/assets/__eco_dev__/pages/react-content.js'],
		]);

		const strategy = new ReactHmrStrategy({
			integrationOf: () => undefined,
			context: createMockContext({
				getWatchedFiles: () => watchedFiles,
			}),
			pageMetadataCache: createPageMetadataCache({
				ownsEntrypoint: (entrypointPath) => entrypointPath === changedEntrypoint,
				initialOwnedEntrypoints: [changedEntrypoint],
			}),
			ownedTemplateExtensions: ['.react.tsx'],
			allTemplateExtensions: ['.react.tsx', '.mdx', '.kita.tsx'],
		});

		const action = await strategy.process(changedEntrypoint);

		expect(action).toEqual({
			type: 'broadcast',
			events: [
				{
					type: 'update',
					path: '/assets/__eco_dev__/pages/react-lab.react.js',
					timestamp: expect.any(Number),
				},
			],
		});
	});

	it('process rebuilds all watched entrypoints for non-entrypoint dependency changes', async () => {
		const entrypointA = path.resolve('/tmp/src/pages/react-lab.react.tsx');
		const entrypointB = path.resolve('/tmp/src/pages/react-content.mdx');
		const changedDependency = path.resolve('/tmp/src/components/theme-toggle.react.tsx');
		const watchedFiles = new Map<string, string>([
			[entrypointA, '/assets/__eco_dev__/pages/react-lab.react.js'],
			[entrypointB, '/assets/__eco_dev__/pages/react-content.js'],
		]);

		const strategy = new ReactHmrStrategy({
			integrationOf: () => undefined,
			context: createMockContext({
				getWatchedFiles: () => watchedFiles,
			}),
			pageMetadataCache: createPageMetadataCache({
				initialOwnedEntrypoints: [entrypointA, entrypointB],
			}),
			getMdxLoaderPlugin: () => ({ name: 'mdx-loader', setup: () => {} }),
			ownedTemplateExtensions: ['.react.tsx', '.mdx'],
			allTemplateExtensions: ['.react.tsx', '.mdx', '.kita.tsx'],
		});

		const action = await strategy.process(changedDependency);

		expect(action).toEqual(
			refreshAction(
				changedDependency,
				expect.arrayContaining([
					{
						type: 'update',
						path: '/assets/__eco_dev__/pages/react-lab.react.js',
						timestamp: expect.any(Number),
					},
					{
						type: 'update',
						path: '/assets/__eco_dev__/pages/react-content.js',
						timestamp: expect.any(Number),
					},
				]),
			),
		);
		expect(action.events?.[0]?.fallback).toHaveLength(2);
	});

	it('process broadcasts only the requested dev transform page when sibling pages are grouped', async () => {
		const changedEntrypoint = path.resolve('/tmp/src/pages/index.tsx');
		const watchedFiles = new Map<string, string>([[changedEntrypoint, devTransformPageUrl('index.js')]]);

		const strategy = new ReactHmrStrategy({
			integrationOf: () => undefined,
			context: createMockContext({
				getWatchedFiles: () => watchedFiles,
			}),
			pageMetadataCache: createPageMetadataCache({
				ownsEntrypoint: (entrypointPath) => entrypointPath === changedEntrypoint,
				initialOwnedEntrypoints: [changedEntrypoint, path.resolve('/tmp/src/pages/dashboard.tsx')],
			}),
		});

		const action = await strategy.process(changedEntrypoint);

		expect(action).toEqual({
			type: 'broadcast',
			events: [
				{
					type: 'update',
					path: devTransformPageUrl('index.js'),
					timestamp: expect.any(Number),
				},
			],
		});
	});

	it('process broadcasts dev transform URLs without rebuilding disk page bundles', async () => {
		const changedEntrypoint = path.resolve('/tmp/src/pages/docs/index.tsx');
		const devTransformUrl = '/assets/__eco_dev__/pages/docs/index.js';
		const watchedFiles = new Map<string, string>([[changedEntrypoint, devTransformUrl]]);

		const strategy = new ReactHmrStrategy({
			integrationOf: () => undefined,
			context: createMockContext({
				getWatchedFiles: () => watchedFiles,
			}),
			pageMetadataCache: createPageMetadataCache({
				ownsEntrypoint: (entrypointPath) => entrypointPath === changedEntrypoint,
				initialOwnedEntrypoints: [changedEntrypoint],
			}),
		});

		const action = await strategy.process(changedEntrypoint);

		expect(action).toEqual({
			type: 'broadcast',
			events: [
				{
					type: 'update',
					path: devTransformUrl,
					timestamp: expect.any(Number),
				},
			],
		});
	});

	it('process broadcasts dev-transform updates for grouped non-page entrypoints', async () => {
		const pageEntrypoint = path.resolve('/tmp/src/pages/index.tsx');
		const islandEntrypoint = path.resolve('/tmp/src/components/counter.tsx');
		const watchedFiles = new Map<string, string>([
			[pageEntrypoint, '/assets/__eco_dev__/pages/index.js'],
			[islandEntrypoint, '/assets/__eco_dev__/components/counter.js'],
		]);

		const strategy = new ReactHmrStrategy({
			integrationOf: () => undefined,
			context: createMockContext({
				getWatchedFiles: () => watchedFiles,
			}),
			pageMetadataCache: createPageMetadataCache({
				initialOwnedEntrypoints: [pageEntrypoint, path.resolve('/tmp/src/pages/dashboard.tsx')],
			}),
		});

		const changedComponent = path.resolve('/tmp/src/components/theme-toggle.tsx');
		const action = await strategy.process(changedComponent);

		expect(action).toEqual(
			refreshAction(changedComponent, [
				{
					type: 'update',
					path: '/assets/__eco_dev__/pages/index.js',
					timestamp: expect.any(Number),
				},
				{
					type: 'update',
					path: '/assets/__eco_dev__/components/counter.js',
					timestamp: expect.any(Number),
				},
			]),
		);
	});

	describe('dependency graph selective invalidation', () => {
		it('matches returns true for dependency-hit files tied to owned entrypoints', () => {
			const watchedFiles = new Map<string, string>([
				[path.resolve('/tmp/src/pages/index.tsx'), '/assets/__eco_dev__/pages/index.js'],
			]);
			const changedComponent = path.resolve('/tmp/src/components/button.tsx');
			const strategy = new ReactHmrStrategy({
				integrationOf: () => undefined,
				context: createMockContext({
					getWatchedFiles: () => watchedFiles,
					getEntrypointDependencyGraph: () => ({
						supportsSelectiveInvalidation: () => true,
						getDependencyEntrypoints: (filePath: string) =>
							filePath === changedComponent
								? new Set([path.resolve('/tmp/src/pages/index.tsx')])
								: new Set(),
						setEntrypointDependencies: () => {},
						clearEntrypointDependencies: () => {},
						reset: () => {},
					}),
				}),
				pageMetadataCache: createPageMetadataCache({
					ownsEntrypoint: (entrypointPath) => entrypointPath === path.resolve('/tmp/src/pages/index.tsx'),
				}),
			});

			expect(strategy.matches(changedComponent)).toBe(true);
		});

		it('matches returns false for dependency-hit files not tied to owned entrypoints', () => {
			const watchedFiles = new Map<string, string>([
				[path.resolve('/tmp/src/pages/index.tsx'), '/assets/__eco_dev__/pages/index.js'],
			]);
			const changedComponent = path.resolve('/tmp/src/components/button.tsx');
			const strategy = new ReactHmrStrategy({
				integrationOf: () => undefined,
				context: createMockContext({
					getWatchedFiles: () => watchedFiles,
					getEntrypointDependencyGraph: () => ({
						supportsSelectiveInvalidation: () => true,
						getDependencyEntrypoints: (filePath: string) =>
							filePath === changedComponent
								? new Set([path.resolve('/tmp/src/pages/other.tsx')])
								: new Set(),
						setEntrypointDependencies: () => {},
						clearEntrypointDependencies: () => {},
						reset: () => {},
					}),
				}),
				pageMetadataCache: createPageMetadataCache({
					ownsEntrypoint: (entrypointPath) => entrypointPath === path.resolve('/tmp/src/pages/index.tsx'),
				}),
			});

			expect(strategy.matches(changedComponent)).toBe(false);
		});

		it('claims a component module the browser loaded, and sends it an update without a fallback when no owned Page imports it directly', async () => {
			const pageEntrypoint = path.resolve('/tmp/src/pages/index.tsx');
			const card = path.resolve('/tmp/src/components/card.tsx');
			const clicker = path.resolve('/tmp/src/components/clicker.tsx');
			const strategy = new ReactHmrStrategy({
				integrationOf: () => undefined,
				context: createMockContext({
					getWatchedFiles: () => new Map([[pageEntrypoint, '/assets/__eco_dev__/pages/index.js']]),
					getEntrypointDependencyGraph: () => ({
						supportsSelectiveInvalidation: () => true,
						getDependencyEntrypoints: (filePath: string) =>
							filePath === clicker ? new Set([card, clicker]) : new Set(),
						setEntrypointDependencies: () => {},
						clearEntrypointDependencies: () => {},
						reset: () => {},
					}),
				}),
				pageMetadataCache: createPageMetadataCache({ initialOwnedEntrypoints: [pageEntrypoint] }),
			});

			expect(strategy.matches(clicker)).toBe(true);
			expect(await strategy.process(clicker)).toEqual(refreshAction(clicker));
		});

		it('keeps the Page update for an edit to a Page module', async () => {
			const pageEntrypoint = path.resolve('/tmp/src/pages/index.tsx');
			const strategy = new ReactHmrStrategy({
				integrationOf: () => undefined,
				context: createMockContext({
					getWatchedFiles: () => new Map([[pageEntrypoint, '/assets/__eco_dev__/pages/index.js']]),
				}),
				pageMetadataCache: createPageMetadataCache({ initialOwnedEntrypoints: [pageEntrypoint] }),
			});

			expect(await strategy.process(pageEntrypoint)).toEqual({
				type: 'broadcast',
				events: [{ type: 'update', path: '/assets/__eco_dev__/pages/index.js', timestamp: expect.any(Number) }],
			});
		});

		it('process rebuilds only affected entrypoints when dependency hits are present', async () => {
			const entrypointA = path.resolve('/tmp/src/pages/page-a.tsx');
			const entrypointB = path.resolve('/tmp/src/pages/page-b.tsx');
			const changedComponent = path.resolve('/tmp/src/components/shared.tsx');
			const watchedFiles = new Map<string, string>([
				[entrypointA, '/assets/__eco_dev__/pages/page-a.js'],
				[entrypointB, '/assets/__eco_dev__/pages/page-b.js'],
			]);

			const strategy = new ReactHmrStrategy({
				integrationOf: () => undefined,
				context: createMockContext({
					getWatchedFiles: () => watchedFiles,
					getEntrypointDependencyGraph: () => ({
						supportsSelectiveInvalidation: () => true,
						getDependencyEntrypoints: (filePath: string) =>
							filePath === changedComponent ? new Set([entrypointA]) : new Set(),
						setEntrypointDependencies: () => {},
						clearEntrypointDependencies: () => {},
						reset: () => {},
					}),
				}),
				pageMetadataCache: createPageMetadataCache({
					ownsEntrypoint: (entrypointPath) =>
						entrypointPath === entrypointA || entrypointPath === entrypointB,
				}),
			});

			const action = await strategy.process(changedComponent);

			expect(action).toEqual(
				refreshAction(changedComponent, [
					{
						type: 'update',
						path: '/assets/__eco_dev__/pages/page-a.js',
						timestamp: expect.any(Number),
					},
				]),
			);
		});

		it('process returns none when dependency hits are present but none map to React-owned watched entrypoints', async () => {
			const entrypointA = path.resolve('/tmp/src/pages/page-a.tsx');
			const nonReactEntrypoint = path.resolve('/tmp/src/pages/other.kita.tsx');
			const changedComponent = path.resolve('/tmp/src/components/shared.tsx');
			const watchedFiles = new Map<string, string>([[entrypointA, '/assets/__eco_dev__/pages/page-a.js']]);

			const strategy = new ReactHmrStrategy({
				integrationOf: () => undefined,
				context: createMockContext({
					getWatchedFiles: () => watchedFiles,
					getEntrypointDependencyGraph: () => ({
						supportsSelectiveInvalidation: () => true,
						getDependencyEntrypoints: (filePath: string) =>
							filePath === changedComponent ? new Set([nonReactEntrypoint]) : new Set(),
						setEntrypointDependencies: () => {},
						clearEntrypointDependencies: () => {},
						reset: () => {},
					}),
				}),
				pageMetadataCache: createPageMetadataCache({
					ownsEntrypoint: (entrypointPath) => entrypointPath === entrypointA,
				}),
			});

			const action = await strategy.process(changedComponent);

			expect(action).toEqual({ type: 'none' });
		});

		it('process reloads for a module that is not refreshable once a hydrated Page of another Integration reads it', async () => {
			const entrypointA = path.resolve('/tmp/src/pages/page-a.tsx');
			const nonReactEntrypoint = path.resolve('/tmp/src/pages/other.kita.tsx');
			const changedComponent = path.resolve('/tmp/src/components/shared.tsx');
			const watchedFiles = new Map<string, string>([[entrypointA, '/assets/__eco_dev__/pages/page-a.js']]);

			const strategy = new ReactHmrStrategy({
				integrationOf: () => undefined,
				allTemplateExtensions: ['.kita.tsx', '.tsx'],
				context: createMockContext({
					isPageFile: (filePath) => filePath === nonReactEntrypoint,
					getWatchedFiles: () => watchedFiles,
					getEntrypointDependencyGraph: () => ({
						supportsSelectiveInvalidation: () => true,
						getDependencyEntrypoints: (filePath: string) =>
							filePath === changedComponent ? new Set([nonReactEntrypoint]) : new Set(),
						setEntrypointDependencies: () => {},
						clearEntrypointDependencies: () => {},
						reset: () => {},
					}),
				}),
				pageMetadataCache: createPageMetadataCache({
					ownsEntrypoint: (entrypointPath) => entrypointPath === entrypointA,
				}),
			});

			const action = await strategy.process(changedComponent);

			expect(action).toEqual({
				type: 'broadcast',
				events: [{ type: 'reload', path: changedComponent, timestamp: expect.any(Number) }],
			});
		});

		it('process triggers a layout refresh when dependency hits only an owned layout entrypoint', async () => {
			const entrypointA = path.resolve('/tmp/src/pages/page-a.tsx');
			const entrypointB = path.resolve('/tmp/src/pages/page-b.tsx');
			const layoutEntrypoint = path.resolve('/tmp/src/layouts/base-layout.tsx');
			const changedComponent = path.resolve('/tmp/src/components/app-shell.tsx');
			const watchedFiles = new Map<string, string>([
				[entrypointA, '/assets/__eco_dev__/pages/page-a.js'],
				[entrypointB, '/assets/__eco_dev__/pages/page-b.js'],
			]);

			const strategy = new ReactHmrStrategy({
				integrationOf: () => undefined,
				context: createMockContext({
					getWatchedFiles: () => watchedFiles,
					getEntrypointDependencyGraph: () => ({
						supportsSelectiveInvalidation: () => true,
						getDependencyEntrypoints: (filePath: string) =>
							filePath === changedComponent ? new Set([layoutEntrypoint]) : new Set(),
						setEntrypointDependencies: () => {},
						clearEntrypointDependencies: () => {},
						reset: () => {},
					}),
				}),
				pageMetadataCache: createPageMetadataCache({
					initialOwnedEntrypoints: [entrypointA, entrypointB],
					ownsEntrypoint: (entrypointPath) =>
						entrypointPath === entrypointA ||
						entrypointPath === entrypointB ||
						entrypointPath === layoutEntrypoint,
				}),
			});

			const action = await strategy.process(changedComponent);

			expect(action).toEqual(refreshAction(changedComponent, [{ type: 'layout-update' }]));
		});

		it('process falls back to all watched entrypoints when dependency graph has no hits', async () => {
			const entrypointA = path.resolve('/tmp/src/pages/page-a.tsx');
			const entrypointB = path.resolve('/tmp/src/pages/page-b.tsx');
			const changedComponent = path.resolve('/tmp/src/components/shared.tsx');
			const watchedFiles = new Map<string, string>([
				[entrypointA, '/assets/__eco_dev__/pages/page-a.js'],
				[entrypointB, '/assets/__eco_dev__/pages/page-b.js'],
			]);

			const strategy = new ReactHmrStrategy({
				integrationOf: () => undefined,
				context: createMockContext({
					getWatchedFiles: () => watchedFiles,
					getEntrypointDependencyGraph: () => ({
						supportsSelectiveInvalidation: () => true,
						getDependencyEntrypoints: () => new Set(),
						setEntrypointDependencies: () => {},
						clearEntrypointDependencies: () => {},
						reset: () => {},
					}),
				}),
				pageMetadataCache: createPageMetadataCache({
					initialOwnedEntrypoints: [entrypointA, entrypointB],
					ownsEntrypoint: (entrypointPath) =>
						entrypointPath === entrypointA || entrypointPath === entrypointB,
				}),
			});

			const action = await strategy.process(changedComponent);

			expect(action).toEqual(
				refreshAction(changedComponent, [
					{
						type: 'update',
						path: '/assets/__eco_dev__/pages/page-a.js',
						timestamp: expect.any(Number),
					},
					{
						type: 'update',
						path: '/assets/__eco_dev__/pages/page-b.js',
						timestamp: expect.any(Number),
					},
				]),
			);
		});

		it('process refreshes the pages that import a changed watched entrypoint', async () => {
			const entrypointA = path.resolve('/tmp/src/pages/page-a.tsx');
			const entrypointB = path.resolve('/tmp/src/pages/page-b.tsx');
			const changedComponent = path.resolve('/tmp/src/components/app-shell.tsx');
			const watchedFiles = new Map<string, string>([
				[entrypointA, '/assets/__eco_dev__/pages/page-a.js'],
				[entrypointB, '/assets/__eco_dev__/pages/page-b.js'],
				[changedComponent, '/assets/__eco_dev__/components/app-shell.js'],
			]);

			const strategy = new ReactHmrStrategy({
				integrationOf: () => undefined,
				context: createMockContext({
					getWatchedFiles: () => watchedFiles,
					getEntrypointDependencyGraph: () => ({
						supportsSelectiveInvalidation: () => true,
						getDependencyEntrypoints: (filePath: string) =>
							filePath === changedComponent ? new Set([entrypointA]) : new Set(),
						setEntrypointDependencies: () => {},
						clearEntrypointDependencies: () => {},
						reset: () => {},
					}),
				}),
				pageMetadataCache: createPageMetadataCache({
					initialOwnedEntrypoints: [entrypointA, entrypointB],
					ownsEntrypoint: (entrypointPath) =>
						entrypointPath === entrypointA ||
						entrypointPath === entrypointB ||
						entrypointPath === changedComponent,
				}),
			});

			const action = await strategy.process(changedComponent);

			expect(action).toEqual(
				refreshAction(changedComponent, [
					{ type: 'update', path: '/assets/__eco_dev__/pages/page-a.js', timestamp: expect.any(Number) },
				]),
			);
			expect(JSON.stringify(action)).not.toContain('page-b.js');
		});
		it('matches gives precedence to watched entrypoint check over dependency graph hits', () => {
			const entrypointA = path.resolve('/tmp/src/pages/page-a.tsx');
			const watchedFiles = new Map<string, string>([[entrypointA, '/assets/__eco_dev__/pages/page-a.js']]);
			const strategy = new ReactHmrStrategy({
				integrationOf: () => undefined,
				context: createMockContext({
					getWatchedFiles: () => watchedFiles,
					getEntrypointDependencyGraph: () => ({
						supportsSelectiveInvalidation: () => true,
						getDependencyEntrypoints: (filePath: string) =>
							filePath === entrypointA ? new Set([path.resolve('/tmp/src/pages/other.tsx')]) : new Set(),
						setEntrypointDependencies: () => {},
						clearEntrypointDependencies: () => {},
						reset: () => {},
					}),
				}),
				pageMetadataCache: createPageMetadataCache({
					ownsEntrypoint: (entrypointPath) => entrypointPath === entrypointA,
				}),
			});

			expect(strategy.matches(entrypointA)).toBe(true);
		});

		it('process gives precedence to watched entrypoint check over dependency graph hits', async () => {
			const entrypointA = path.resolve('/tmp/src/pages/page-a.tsx');
			const entrypointB = path.resolve('/tmp/src/pages/page-b.tsx');
			const watchedFiles = new Map<string, string>([
				[entrypointA, '/assets/__eco_dev__/pages/page-a.js'],
				[entrypointB, '/assets/__eco_dev__/pages/page-b.js'],
			]);

			const strategy = new ReactHmrStrategy({
				integrationOf: () => undefined,
				context: createMockContext({
					getWatchedFiles: () => watchedFiles,
					getEntrypointDependencyGraph: () => ({
						supportsSelectiveInvalidation: () => true,
						getDependencyEntrypoints: (filePath: string) =>
							filePath === entrypointA ? new Set([entrypointB]) : new Set(),
						setEntrypointDependencies: () => {},
						clearEntrypointDependencies: () => {},
						reset: () => {},
					}),
				}),
				pageMetadataCache: createPageMetadataCache({
					ownsEntrypoint: (entrypointPath) =>
						entrypointPath === entrypointA || entrypointPath === entrypointB,
				}),
			});

			const action = await strategy.process(entrypointA);

			expect(action).toEqual({
				type: 'broadcast',
				events: [
					{
						type: 'update',
						path: '/assets/__eco_dev__/pages/page-a.js',
						timestamp: expect.any(Number),
					},
				],
			});
		});
	});
});
