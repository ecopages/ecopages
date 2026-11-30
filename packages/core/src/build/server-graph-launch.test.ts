import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import { path } from '@ecopages/file-system/path';
import { hasDiscoveryRecord } from '../plugins/component-import-discovery.ts';
import {
	publishServerGraph,
	restoreServerGraphDiscovery,
	serverGraphStagingDir,
	serverGraphStagingRoot,
} from './server-graph-launch.ts';

const roots: string[] = [];

function stage(withManifest: boolean) {
	const root = path.fromNative(mkdtempSync(path.join(tmpdir(), 'server-graph-launch-')));
	roots.push(root);
	const distServerDir = path.join(root, 'dist/server');
	const serverDir = serverGraphStagingDir(distServerDir);
	mkdirSync(serverDir, { recursive: true });
	writeFileSync(path.join(serverDir, 'app.mjs'), 'export {};\n');
	if (withManifest) writeFileSync(path.join(serverDir, 'manifest.json'), '{"serverEntry":"app.mjs"}\n');
	mkdirSync(distServerDir, { recursive: true });
	writeFileSync(path.join(distServerDir, 'stale.mjs'), 'export {};\n');
	return { serverDir, distServerDir };
}

afterEach(() => {
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('serverGraphStagingDir', () => {
	it('stages beside <distDir> at the depth of <distDir>/server', () => {
		expect(serverGraphStagingDir('/app/out/web/server')).toBe('/app/out/.web.server-graph/staged');
		expect(path.relative('/app/out/.web.server-graph/staged', '/app/node_modules')).toBe(
			path.relative('/app/out/web/server', '/app/node_modules'),
		);
	});
});

describe('publishServerGraph', () => {
	it('replaces <distDir>/server with the staged graph once the build wrote its deploy manifest', () => {
		const prepared = stage(true);

		expect(publishServerGraph(prepared)).toBe('published');
		expect(existsSync(serverGraphStagingRoot(prepared.distServerDir))).toBe(false);
		expect(readFileSync(path.join(prepared.distServerDir, 'manifest.json'), 'utf8')).toContain('app.mjs');
		expect(existsSync(path.join(prepared.distServerDir, 'stale.mjs'))).toBe(false);
	});

	it('removes the staged graph of a build that needs no server', () => {
		const prepared = stage(false);

		expect(publishServerGraph(prepared)).toBe('discarded');
		expect(existsSync(serverGraphStagingRoot(prepared.distServerDir))).toBe(false);
	});
});

describe('restoreServerGraphDiscovery', () => {
	it('restores what discovery reached in the prepare process, and publication drops the file', () => {
		const prepared = stage(true);
		const appRoot = path.dirname(path.dirname(prepared.distServerDir));
		mkdirSync(path.join(appRoot, 'src'), { recursive: true });
		writeFileSync(path.join(appRoot, 'src/card.lit.tsx'), '');
		writeFileSync(path.join(appRoot, 'src/card.module.css'), '');
		writeFileSync(
			path.join(prepared.serverDir, 'discovery.json'),
			JSON.stringify({ 'src/card.lit.tsx': ['src/card.module.css'] }),
		);

		restoreServerGraphDiscovery(prepared.serverDir, appRoot);
		publishServerGraph(prepared);

		expect(hasDiscoveryRecord(appRoot, path.join(appRoot, 'src/card.module.css'))).toBe(true);
		expect(existsSync(path.join(prepared.distServerDir, 'discovery.json'))).toBe(false);
	});
});
