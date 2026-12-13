import { describe, expect, it, vi } from 'vitest';
import { ErrorPageRenderer } from './error-page-renderer.ts';
import { SemanticErrorPageExporter } from './semantic-error-page-exporter.ts';

describe('SemanticErrorPageExporter', () => {
	it('writes artifacts and skips occupied pathnames', async () => {
		const errorPageRenderer = {
			render: vi.fn(async ({ kind }: { kind: string }) => ({
				body: kind === 'notFound' ? '<html>404</html>' : `<html>${kind}</html>`,
			})),
			customSourceName: vi.fn(() => undefined),
			publicFile: vi.fn(() => undefined),
		} as unknown as ErrorPageRenderer;
		const writeCalls: Array<{
			pathname: string;
			activeStaticPathnames: Set<string>;
			createContents: () => Promise<string | Buffer>;
		}> = [];
		const writeArtifact = vi.fn(async (input: (typeof writeCalls)[number]) => {
			writeCalls.push(input);
		});
		const exporter = new SemanticErrorPageExporter({ errorPageRenderer, writeArtifact });
		const activeStaticPathnames = new Set(['/500']);

		await exporter.export(activeStaticPathnames);

		expect(writeCalls.map((call) => call.pathname).sort()).toEqual(['/400', '/401', '/403', '/404', '/409']);
		expect(writeCalls.find((call) => call.pathname === '/404')).toMatchObject({
			pathname: '/404',
			activeStaticPathnames,
		});
		expect(errorPageRenderer.render).not.toHaveBeenCalled();

		const html = await writeCalls.find((call) => call.pathname === '/404')?.createContents();
		expect(html).toBe('<html>404</html>');
		expect(errorPageRenderer.render).toHaveBeenCalledWith({ kind: 'notFound' });
	});

	function createExporter(overrides: { customSource?: Record<string, string>; publicFiles?: string[] }) {
		const errorPageRenderer = {
			render: vi.fn(async () => ({ body: '<html>error</html>' })),
			customSourceName: vi.fn((kind: string) => overrides.customSource?.[kind]),
			publicFile: vi.fn((kind: string) =>
				overrides.publicFiles?.includes(kind) ? `/public/${kind}.html` : undefined,
			),
		} as unknown as ErrorPageRenderer;
		const writeArtifact = vi.fn(async (_input: { pathname: string; source?: string }) => {});
		return { exporter: new SemanticErrorPageExporter({ errorPageRenderer, writeArtifact }), writeArtifact };
	}

	it('does not write a built-in default that a public file replaces', async () => {
		const { exporter, writeArtifact } = createExporter({ publicFiles: ['notFound', 'serverError'] });

		await exporter.export(new Set());

		expect(writeArtifact.mock.calls.map(([call]) => call.pathname).sort()).toEqual([
			'/400',
			'/401',
			'/403',
			'/409',
		]);
	});

	it('writes a custom error page with its source, even when a public file exists, so the writer can fail on both', async () => {
		const { exporter, writeArtifact } = createExporter({
			customSource: { notFound: '/app/src/pages/404.tsx' },
			publicFiles: ['notFound'],
		});

		await exporter.export(new Set());

		const notFound = writeArtifact.mock.calls.find(([call]) => call.pathname === '/404')?.[0];
		expect(notFound?.source).toBe('/app/src/pages/404.tsx');
		const forbidden = writeArtifact.mock.calls.find(([call]) => call.pathname === '/403')?.[0];
		expect(forbidden?.source).toBeUndefined();
	});
});
