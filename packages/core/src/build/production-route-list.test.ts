import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it } from 'vitest';
import { fileSystem } from '@ecopages/file-system';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import { SourceKeys } from '../utils/source-key.ts';
import {
	loadProductionTemplateRoutes,
	readProductionRouteList,
	recordedRouteSourceKeys,
	writeProductionRouteList,
} from './production-route-list.ts';

describe('production route list', () => {
	const tempDirs: string[] = [];

	afterEach(() => {
		for (const tempDir of tempDirs.splice(0)) {
			fileSystem.remove(tempDir);
		}
	});

	function createAppConfig(): EcoPagesAppConfig {
		const rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-route-list-')));
		tempDirs.push(rootDir);
		return {
			rootDir,
			distDir: 'dist',
			absolutePaths: { distDir: path.join(rootDir, 'dist') },
			appRuntime: { sourceKeys: new SourceKeys(rootDir) },
		} as unknown as EcoPagesAppConfig;
	}

	it('round-trips filesystem routes relative to the app root', () => {
		const appConfig = createAppConfig();
		const filePath = path.join(appConfig.rootDir, 'src/pages/about.tsx');

		writeProductionRouteList(appConfig, [
			{ pathname: '/about', kind: 'exact', role: 'page', filePath, paramNames: [] },
		]);

		expect(loadProductionTemplateRoutes(appConfig)).toEqual([
			{ pathname: '/about', kind: 'exact', role: 'page', filePath, paramNames: [] },
		]);
	});

	it('records the source key of each route, so a start keys its module without reading the source folder', () => {
		const appConfig = createAppConfig();
		const siblingDir = path.join(path.dirname(appConfig.rootDir), `${path.basename(appConfig.rootDir)}-site`);
		tempDirs.push(siblingDir);
		fileSystem.write(path.join(siblingDir, 'package.json'), JSON.stringify({ name: 'shared-site' }));
		const filePath = path.join(siblingDir, 'pages/about.tsx');
		fileSystem.write(filePath, '');

		writeProductionRouteList(appConfig, [
			{ pathname: '/about', kind: 'exact', role: 'page', filePath, paramNames: [] },
		]);
		const list = readProductionRouteList(appConfig);

		expect(list && recordedRouteSourceKeys(list)).toEqual({
			[`../${path.basename(siblingDir)}/pages/about.tsx`]: 'package:shared-site/pages/about.tsx',
		});
	});

	it('takes a list whose routes carry no source key as no list', () => {
		const appConfig = createAppConfig();
		fileSystem.write(
			path.join(appConfig.rootDir, 'dist/server/routes.json'),
			JSON.stringify({
				buildId: 'b',
				routes: [
					{ pathname: '/', kind: 'exact', role: 'page', filePath: 'src/pages/index.tsx', paramNames: [] },
				],
			}),
		);

		expect(readProductionRouteList(appConfig)).toBeUndefined();
	});
});
