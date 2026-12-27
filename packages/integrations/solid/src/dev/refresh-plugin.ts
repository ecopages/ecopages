import type { EcoBuildPlugin } from '@ecopages/core/integration/build';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { REFRESH_PACKAGE } from '../solid.constants.ts';
import { prepareRefresh } from './refreshable-module.ts';

const withoutQuery = (id: string) => id.replace(/[?#].*$/, '');

/**
 * Registers each component of the module at `sourcePath` with Solid's refresh runtime, so an edit replaces it in the
 * running page.
 *
 * @remarks
 * It runs before the compiler and leaves the JSX as it is.
 */
export function createRefreshPlugin(sourcePath: string): EcoBuildPlugin {
	const modulePath = path.resolve(fileSystem.realpath(sourcePath));
	return {
		name: 'ecopages-solid-refresh',
		environments: ['browser'],
		setup(build) {
			const isModule = (id: string) => path.resolve(withoutQuery(id)) === modulePath;
			build.transform({ filter: /\.[jt]sx(?:\?.*)?$/ }, (code, id) =>
				isModule(id) ? prepareRefresh(modulePath, code, REFRESH_PACKAGE) : undefined,
			);
			build.transform({ filter: /\.[jt]sx(?:\?.*)?$/ }, async (code, id) => {
				if (!isModule(id)) return undefined;
				const { default: compiler } = await import('@solidjs/compiler');
				const result = compiler.transformRefresh(code, {
					filename: modulePath,
					bundler: 'vite',
					importSource: 'solid-js/refresh',
					sourceMap: true,
				});
				return { code: result.code, map: result.map ?? undefined };
			});
		},
	};
}
