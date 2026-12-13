import { describe, expect, it } from 'vitest';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import type { PageFormat } from '../../utils/page-format.ts';
import { resolveBuildEnvironmentOptions } from './build-environment-options.ts';

const appConfig = (basePath: string, pageFormat: PageFormat = 'directory') =>
	({ rootDir: '/project', basePath, build: { pageFormat } }) as EcoPagesAppConfig;

describe('resolveBuildEnvironmentOptions', () => {
	it('defines the base path for browser code', () => {
		expect(resolveBuildEnvironmentOptions('browser', appConfig('/sub')).define).toMatchObject({
			'process.env.__ECOPAGES_BASE_PATH__': '"/sub"',
		});
		expect(resolveBuildEnvironmentOptions('browser', appConfig('')).define).toMatchObject({
			'process.env.__ECOPAGES_BASE_PATH__': '""',
		});
	});

	it('defines the baseUrl of browser code as the origin the page was loaded from', () => {
		expect(resolveBuildEnvironmentOptions('browser', appConfig('/sub')).define).toMatchObject({
			'process.env.__ECOPAGES_BASE_URL__': 'globalThis.location.origin',
		});
	});

	it('defines the page format for browser code', () => {
		expect(resolveBuildEnvironmentOptions('browser', appConfig('', 'file')).define).toMatchObject({
			'process.env.__ECOPAGES_PAGE_FORMAT__': '"file"',
		});
		expect(resolveBuildEnvironmentOptions('browser', appConfig('')).define).toMatchObject({
			'process.env.__ECOPAGES_PAGE_FORMAT__': '"directory"',
		});
	});

	it('leaves server code to read the process environment', () => {
		expect(resolveBuildEnvironmentOptions('server', appConfig('/sub')).define).toBeUndefined();
	});
});
