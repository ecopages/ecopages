import { isServerOnlyModuleSpecifier } from '../../utils/file-roles.ts';
import { isNodeBuiltinSpecifier } from '../../utils/node-builtin.ts';
import { isContentServerVirtualModule } from '../contracts/content-virtual-modules.ts';

/**
 * Whether an import with this specifier must not reach the browser: a Node builtin, a content collection's `/server`
 * module, or a `.server` module.
 */
export function isServerOnlySpecifier(specifier: string): boolean {
	return (
		isNodeBuiltinSpecifier(specifier) ||
		isContentServerVirtualModule(specifier) ||
		isServerOnlyModuleSpecifier(specifier)
	);
}
