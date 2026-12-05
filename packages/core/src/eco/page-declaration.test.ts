import { path } from '@ecopages/file-system/path';
import { describe, expect, it, vi } from 'vitest';
import { createRenderContext } from '../adapters/shared/runtime/render-context.ts';
import { ExplicitStaticRouteMatcher } from '../adapters/shared/http/explicit-static-route-matcher.ts';
import { createViewReference } from '../build/server/view-reference.ts';
import { resolveStaticView } from '../build/server/resolve-static-view.ts';
import { requireAppRuntime } from '../utils/app-runtime.ts';
import { createMockAppConfig } from '../route-renderer/orchestration/integration-renderer.test-fixtures.ts';
import { assertViewDeclaredIn } from './page-declaration.ts';
import { SourceKeys } from '../utils/source-key.ts';
import type { EcoComponent } from '../types/contracts.ts';

const rootDir = path.resolve('/app');
const viewFile = path.join(rootDir, 'views/about.tsx');
const keys = new SourceKeys(rootDir);

function viewIdentifiedBy(file: string, defaultPage: boolean = true): EcoComponent {
	const view = (() => 'view') as EcoComponent;
	view.config = {
		identity: {
			id: 'about',
			file: path.relative(rootDir, file),
			integration: 'shape',
			defaultPage,
		},
	};
	return view;
}

describe('assertViewDeclaredIn', () => {
	it('accepts a view whose literal eco.page() call is in its own file', () => {
		expect(() => assertViewDeclaredIn(viewFile, viewIdentifiedBy(viewFile), keys)).not.toThrow();
	});

	it('fails a script view whose call the file does not default-export, such as one a wrapper in it returns', () => {
		expect(() => assertViewDeclaredIn(viewFile, viewIdentifiedBy(viewFile, false), keys)).toThrow(
			'A route file declares its Page with a literal `eco.page(...)` call in that file',
		);
	});

	it('accepts a Page of a file that is not a script module, which the file itself declares', () => {
		const htmlFile = path.join(rootDir, 'views/about.html');
		expect(() => assertViewDeclaredIn(htmlFile, viewIdentifiedBy(htmlFile, false), keys)).not.toThrow();
	});

	it('fails a view made by a wrapper in another file with the literal-call message', () => {
		const wrapped = viewIdentifiedBy(path.join(rootDir, 'views/_create-view.tsx'));

		expect(() => assertViewDeclaredIn(viewFile, wrapped, keys)).toThrow(
			'A route file declares its Page with a literal `eco.page(...)` call in that file',
		);
	});
});

describe('explicit views', () => {
	it('fails app.static for a view whose file holds the call but does not default-export it, such as a wrapper', async () => {
		const appConfig = createMockAppConfig({ rootDir });
		const runtime = requireAppRuntime(appConfig);
		vi.spyOn(runtime.moduleLoader, 'importSourceModule').mockResolvedValue({
			default: viewIdentifiedBy(viewFile, false),
		});
		const loader = resolveStaticView(appConfig, createViewReference(viewFile) as never);

		await expect(loader()).rejects.toThrow('literal `eco.page(...)` call');
	});

	it("fails app.static for a loader that names its file when the Page it loads is not that file's", async () => {
		const appConfig = createMockAppConfig({ rootDir });
		const loader = Object.assign(async () => ({ default: viewIdentifiedBy(viewFile, false) }), {
			filePath: viewFile,
		});

		await expect(resolveStaticView(appConfig, loader as never)()).rejects.toThrow('literal `eco.page(...)` call');
	});

	it('serves a loader that names no file, whatever Page it loads', async () => {
		const appConfig = createMockAppConfig({ rootDir });
		const page = viewIdentifiedBy(viewFile, false);
		const loader = async () => ({ default: page });

		await expect(resolveStaticView(appConfig, loader as never)()).resolves.toEqual({ default: page });
	});

	it('serves an inline Page app.static receives, whichever export of its file holds it', async () => {
		const appConfig = createMockAppConfig({ rootDir });
		const renderExplicitView = vi.fn(async () => new Response('about'));
		const matcher = new ExplicitStaticRouteMatcher({
			appConfig,
			routeRendererFactory: { getExplicitViewRenderer: () => ({ renderExplicitView }) as never },
			staticRoutes: [{ path: '/about', loader: resolveStaticView(appConfig, viewIdentifiedBy(viewFile, false)) }],
		});

		const response = await matcher.handleMatch(matcher.match('http://localhost:3000/about')!);

		expect(await response.text()).toBe('about');
	});

	it('fails ctx.render for a wrapped view imported by reference', async () => {
		const wrapped = viewIdentifiedBy(path.join(rootDir, 'views/_create-view.tsx'));
		const context = createRenderContext({
			integrations: [],
			sourceKeys: keys,
			importServerModule: async () => ({ default: wrapped }),
		});

		await expect(context.render(createViewReference(viewFile) as never, {})).rejects.toThrow(
			'literal `eco.page(...)` call',
		);
	});
});
