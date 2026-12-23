import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testIntegration, TestStringRenderer } from '../../__fixtures__/test-integration.ts';
import { BrowserBundleService } from '../../assets/browser-bundle.service.ts';
import { finalizeEcoPagesConfig } from '../../config/assembly/finalize-config.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { DevModuleAccess } from '../../dev/transform-server/dev-module-access.ts';
import { DevTransformBundler } from '../../dev/transform-server/dev-transform-bundler.ts';
import { DevTransformVendorRegistry } from '../../dev/transform-server/dev-transform-vendor-registry.ts';
import type { IntegrationPlugin } from '../../plugins/integration-plugin.ts';
import { assertBuildSucceeded } from '../build-log.ts';
import { foreignBoundaryVariant } from './foreign-boundary.ts';

const REPOSITORY = path.fromFileUrl(new URL('../../../../../', import.meta.url));
const DOCS_PAGE = path.join(REPOSITORY, 'apps/docs/src/content/docs/plugins/custom-integration.mdx');

/** The example of the docs page's "Compile Browser Modules" section, as readers copy it. */
function readExample(): string {
	const section = readFileSync(DOCS_PAGE, 'utf8').split('## Compile Browser Modules')[1];
	const example = section && /```typescript\n([\s\S]*?)\n```/.exec(section)?.[1];
	if (!example) throw new Error('The page has no example under "Compile Browser Modules".');
	return example;
}

describe('the browser module example of the custom Integration page', () => {
	let root: string;
	let config: EcoPagesAppConfig;

	const write = (file: string, content: string) => {
		mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
		writeFileSync(path.join(root, file), content);
	};

	const buildForProduction = async (file: string) => {
		const result = await new BrowserBundleService(config).bundle({
			entrypoints: { entry: path.join(root, file) },
			outdir: path.join(root, 'dist'),
			external: ['@ecopages/core', 'custom-integration/foreign-boundary'],
			lane: 'build',
			minify: false,
		});
		assertBuildSucceeded(result, 'Build failed');
		return readFileSync(result.outputs[0]!.path, 'utf8');
	};

	const compileForDevelopment = async (file: string, variant?: string) => {
		const access = new DevModuleAccess({ srcDir: config.absolutePaths.srcDir, workspaceRoot: root });
		const bundler = new DevTransformBundler({
			appConfig: config,
			access,
			vendorRegistry: new DevTransformVendorRegistry({ appConfig: config }),
		});
		return (await bundler.compileModule(access.authorize(path.join(root, file))!, variant)).code;
	};

	beforeAll(async () => {
		root = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-custom-integration-docs-'))));
		mkdirSync(path.join(root, 'node_modules/@ecopages'), { recursive: true });
		symlinkSync(path.join(REPOSITORY, 'packages/core'), path.join(root, 'node_modules/@ecopages/core'), 'junction');

		write('integration/index.ts', readExample());
		write(
			'integration/compile-jsx.ts',
			'export const compileJsx = (code: string, id: string) => ({ code: `${code}\\nglobalThis.compiled = true;` });\n',
		);
		write(
			'integration/serve.ts',
			`import { createIntegrationRenderer, defineServeIntegration } from '@ecopages/core/integration';
const CustomRenderer = createIntegrationRenderer('custom-integration');
export const createServeIntegration = () => defineServeIntegration({
	name: 'custom-integration',
	extensions: ['.custom.tsx'],
	renderer: (base) => new CustomRenderer(base),
	bundlesPageDependencies: false,
	acceptsParams: true,
	integrationDependencies: [],
});
`,
		);
		write(
			'src/card.other.tsx',
			"import { eco } from '@ecopages/core';\nexport const Card = eco.component({ render: () => 'card' });\n",
		);
		write('src/cards.ts', "export { Card } from './card.other.tsx';\n");
		write('src/database.server.ts', "export const query = () => 'secret query';\n");
		write(
			'src/article.custom.tsx',
			`import { eco } from '@ecopages/core';
import { Card } from './cards.ts';
import { query } from './database.server.ts';
export default eco.page({ props: async () => query(), render: () => [Card, 'article'] });
`,
		);

		const { CustomIntegration } = (await import(path.join(root, 'integration/index.ts'))) as {
			CustomIntegration: new () => IntegrationPlugin<unknown>;
		};
		config = await finalizeEcoPagesConfig({
			rootDir: root,
			integrations: [
				new CustomIntegration(),
				testIntegration({ name: 'other', extensions: ['.other.tsx'], renderer: TestStringRenderer }),
			],
		});
	});

	afterAll(() => {
		rmSync(root, { recursive: true, force: true });
	});

	it('compiles a Page for production without its server-only code and foreign Components', async () => {
		const code = await buildForProduction('src/article.custom.tsx');

		expect(code).toContain('article');
		expect(code).toContain('globalThis.compiled = true');
		expect(code).toContain('foreignBoundaryReference(');
		expect(code).not.toContain('query');
		expect(code).not.toContain("'card'");
	});

	it('compiles the same Page and the module it shares for development', async () => {
		const page = await compileForDevelopment('src/article.custom.tsx');
		const shared = await compileForDevelopment('src/cards.ts', foreignBoundaryVariant('custom-integration'));

		expect(page).toContain('globalThis.compiled = true');
		expect(page).toContain(`cards.ts?eco-variant=${foreignBoundaryVariant('custom-integration')}`);
		expect(page).not.toContain('query');
		expect(shared).toContain('foreignBoundaryReference(');
		expect(shared).not.toMatch(/(?:from|import) *["'][^"']*card\.other\.tsx/);
	});
});
