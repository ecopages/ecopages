import { describe, expect, it } from 'vitest';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { resolveBuildEnvironmentOptions } from './build-environment-options.ts';

const appConfig = (basePath: string) => ({ rootDir: '/project', basePath }) as EcoPagesAppConfig;

describe('resolveBuildEnvironmentOptions', () => {
	it('defines the base path for browser code', () => {
		expect(resolveBuildEnvironmentOptions('browser', appConfig('/sub')).define).toMatchObject({
			'process.env.__ECOPAGES_BASE_PATH__': '"/sub"',
		});
		expect(resolveBuildEnvironmentOptions('browser', appConfig('')).define).toMatchObject({
			'process.env.__ECOPAGES_BASE_PATH__': '""',
		});
	});

	it('leaves server code to read the process environment', () => {
		expect(resolveBuildEnvironmentOptions('server', appConfig('/sub')).define).toBeUndefined();
	});
});
