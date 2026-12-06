import { describe, expect, it, vi } from 'vitest';
import { registerBunViewReferences } from './bun-view-references.js';

type OnLoadResult = { contents: string; loader: string } | undefined;
type OnLoad = { filter: RegExp; callback: (args: { path: string }) => OnLoadResult };

/**
 * A stand-in for Bun's runtime plugin API: `load` runs the matching `onLoad` callbacks in order, as Bun does, for a
 * file named in forward slashes and handed to the callbacks as `spell` names it.
 */
function fakeBun(options: { fallsThrough: boolean; spell?: (file: string) => string }) {
	const spell = options.spell ?? ((file: string) => file);
	const loaders: OnLoad[] = [];
	const bun = {
		plugin: ({
			setup,
		}: {
			setup: (builder: { onLoad: (o: { filter: RegExp }, c: OnLoad['callback']) => void }) => void;
		}) => setup({ onLoad: ({ filter }, callback) => loaders.push({ filter, callback }) }),
	};
	const load = (file: string): OnLoadResult | 'source' => {
		const runtimePath = spell(file);
		for (const { filter, callback } of loaders) {
			if (!filter.test(runtimePath)) continue;
			const result = callback({ path: runtimePath });
			if (result !== undefined) return result;
			if (!options.fallsThrough) throw new Error('onLoad() expects an object returned');
		}
		return 'source';
	};
	const importModule = async (file: string) => (load(file) === 'source' ? { loadedBySource: true } : {});
	return { bun, load, importModule };
}

const probeFile = '/repo/packages/ecopages/bin/bun-onload-fallthrough-probe.js';
const integrations = [{ name: 'jsx', extensions: ['.tsx'] }];

describe('registerBunViewReferences', () => {
	it('intercepts exactly the scanned views where onLoad cannot fall through', async () => {
		const { bun, load, importModule } = fakeBun({ fallsThrough: false });
		const loadIntegrations = vi.fn(async () => integrations);

		await registerBunViewReferences({
			bun,
			probeFile,
			importModule,
			loadIntegrations,
			viewOwnerOf: () => undefined,
			scanViews: async () => new Map([['/app/views/post.tsx', 'jsx']]),
		});

		expect(load('/app/views/post.tsx')).toMatchObject({ loader: 'js' });
		expect(load('/app/ui/widget.tsx')).toBe('source');
		expect(loadIntegrations).not.toHaveBeenCalled();
	});

	it('spells the scanned views as Bun spells paths on Windows', async () => {
		const spell = (file: string) => file.replaceAll('/', '\\');
		const { bun, load, importModule } = fakeBun({ fallsThrough: false, spell });

		await registerBunViewReferences({
			bun,
			probeFile: 'D:/repo/packages/ecopages/bin/bun-onload-fallthrough-probe.js',
			importModule,
			loadIntegrations: async () => integrations,
			viewOwnerOf: () => undefined,
			scanViews: async () => new Map([['D:/app/views/post.tsx', 'jsx']]),
		});

		expect(load('D:/app/views/post.tsx')).toMatchObject({ contents: expect.stringContaining('post.tsx') });
		expect(load('D:/app/ui/widget.tsx')).toBe('source');
	});

	it('scans nothing where onLoad falls through, and leaves plain files to the next loader', async () => {
		const { bun, load, importModule } = fakeBun({ fallsThrough: true });
		const scanViews = vi.fn(async () => new Map<string, string>());

		await registerBunViewReferences({
			bun,
			probeFile,
			importModule,
			loadIntegrations: async () => integrations,
			viewOwnerOf: (_integrations: unknown, file: string) =>
				file.includes('/views/') ? integrations[0] : undefined,
			scanViews,
		});

		expect(load('/app/views/post.tsx')).toMatchObject({ loader: 'js' });
		expect(load('/app/ui/widget.tsx')).toBe('source');
		expect(scanViews).not.toHaveBeenCalled();
	});

	it('fails when the probe callback never ran, since the path spelling is then unknown', async () => {
		const { bun, importModule } = fakeBun({ fallsThrough: false, spell: (file) => file.toUpperCase() });

		await expect(
			registerBunViewReferences({
				bun,
				probeFile,
				importModule,
				loadIntegrations: async () => integrations,
				viewOwnerOf: () => undefined,
				scanViews: async () => new Map(),
			}),
		).rejects.toThrow('never ran');
	});
});
