import type { RolldownPlugin } from 'rolldown';
import { findServerOnlyExports, SERVER_ONLY_EXPORT_MARK } from '../browser-graph/server-only-export.ts';
import { fromRolldownModuleId } from './rolldown-module-id.ts';

/**
 * Fails a browser build whose code uses an export that `removeServerOnlyCode` took the code out of.
 *
 * @remarks
 * That transform sees one module, and not always which of its exports the browser uses. The bundler knows it once it
 * has removed what nothing uses: such an export that is still there is used. An entry and a module that a dynamic
 * `import()` loads keep every export, so theirs say nothing and throw in the browser when called.
 */
export function createServerOnlyExportGuardPlugin(): RolldownPlugin {
	const modules = new Set<string>();
	return {
		name: 'ecopages-server-only-export-guard',
		transform: {
			order: 'post',
			filter: { code: SERVER_ONLY_EXPORT_MARK },
			handler(_code, id) {
				modules.add(id);
				return null;
			},
		},
		generateBundle(_outputOptions, bundle) {
			for (const id of modules) {
				const info = this.getModuleInfo(id);
				if (!info || info.isEntry || info.dynamicImporters.length > 0) continue;
				for (const output of Object.values(bundle)) {
					const rendered = output.type === 'chunk' ? output.modules[id]?.code : undefined;
					const [name] = findServerOnlyExports(rendered ?? '');
					if (name === undefined) continue;
					this.error(
						`[ecopages] Browser code uses '${name}' of ${fromRolldownModuleId(id)}, which needs a server-only import, so the browser build has no code for it. Call it only from server-only Page options such as props, or move what the browser needs into a module without that import.`,
					);
				}
			}
		},
	};
}
