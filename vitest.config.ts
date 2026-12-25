/**
 * Root Vitest config: `shared-core` (node), `browser`, `solid`, whose tests hold JSX only Solid's compiler reads, and one
 * project per app or template that keeps its own `@` alias: `docs`, `docs-starter`, `llm-wiki`, `eco-commerce` and
 * `ecoshop`.
 */
import { defineConfig, configDefaults } from 'vitest/config';

/**
 * @remarks
 * Local runs use half the cores, so a commit hook in one checkout leaves room for builds and tests in others
 * (measured on 10 cores: 33.4 s at half against 31.8 s at the default). CI keeps Vitest's default.
 */
const localMaxWorkers = process.env.CI ? undefined : '50%';

/**
 * A project that keeps its own config file.
 *
 * @remarks
 * A project listed by path does not inherit `maxWorkers`, and Vitest refuses to run projects with different limits
 * together. An inline project that extends a config takes neither its name nor its folder, so both are given here.
 */
const configuredProject = (name: string, root: string, configFile = `${root}/vitest.config.ts`) => ({
	extends: configFile,
	root,
	test: { name, maxWorkers: localMaxWorkers },
});

const sharedCoreOptions = {
	environment: 'node',
	unstubEnvs: true,
	unstubGlobals: true,
	restoreMocks: true,
} as const;

const STATIC_EXPORT_TEST = 'playground/kitchen-sink/bench/static-build-export.test.ts';

/**
 * The export conditions without `development`, for the test that runs a production build.
 *
 * @remarks
 * Vitest resolves packages with the `development` condition, while the server modules a build emits import the
 * production files. A renderer of a package with both, such as Lit or Solid, would then run two copies of it.
 */
const nonDevelopmentConditions = ['module', 'node'];

export default defineConfig({
	test: {
		silent: 'passed-only',
		maxWorkers: localMaxWorkers,
		projects: [
			configuredProject('browser', '.', './vitest.browser.config.ts'),
			configuredProject('solid', './packages/integrations/solid'),
			configuredProject('docs', './apps/docs'),
			configuredProject('docs-starter', './templates/docs-starter'),
			configuredProject('llm-wiki', './templates/llm-wiki/app'),
			configuredProject('eco-commerce', './templates/eco-commerce'),
			configuredProject('ecoshop', './templates/ecoshop'),
			{
				test: {
					name: 'shared-core',
					...sharedCoreOptions,
					include: [
						'packages/codemod/**/*.test.ts',
						'packages/core/src/**/*.test.ts',
						'packages/core/src/**/*.test.tsx',
						'packages/__internals/**/*.test.ts',
						'packages/__internals/**/*.test.tsx',
						'packages/ecopages/**/*.test.ts',
						'packages/processors/**/*.test.ts',
						'packages/processors/**/*.test.tsx',
						'packages/integrations/**/*.test.ts',
						'packages/integrations/**/*.test.tsx',
						'packages/file-system/**/*.test.ts',
						'packages/docs-kit/**/*.test.ts',
						'packages/react-router/**/*.test.ts',
						'packages/react-router/**/*.test.tsx',
						'packages/dev-toolbar/**/*.test.ts',
						'packages/dev-toolbar/**/*.test.tsx',
						'e2e/fixtures/*/*.test.ts',
						'e2e/utils/**/*.test.ts',
						'e2e/scripts/**/*.test.ts',
						'e2e/playwright/**/*.test.ts',
						'scripts/**/*.test.ts',
						'playground/explicit-routes/src/**/*.test.ts',
						'playground/kitchen-sink/bench/*.test.ts',
						'playground/kitchen-sink/bench/lib/**/*.test.ts',
					],
					exclude: [
						...configDefaults.exclude,
						'packages/**/*.test.node.ts',
						'packages/**/*.test.bun.ts',
						'packages/integrations/solid/**',
						STATIC_EXPORT_TEST,
					],
				},
			},
			{
				ssr: {
					resolve: { conditions: nonDevelopmentConditions, externalConditions: nonDevelopmentConditions },
				},
				test: { name: 'static-export', ...sharedCoreOptions, include: [STATIC_EXPORT_TEST] },
			},
		],
	},
});
