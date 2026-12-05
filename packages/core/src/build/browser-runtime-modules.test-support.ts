import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';

export const REPO_ROOT = fileSystem.realpath(path.fromFileUrl(new URL('../../../../', import.meta.url)));

export const BROWSER_RUNTIME_MODULES = [
	'packages/browser-router/src/client/active-router.ts',
	'packages/core/src/router/client/navigation-coordinator.ts',
	'packages/core/src/client/navigation-scripts/registry.ts',
	'packages/core/src/hmr/client/hmr-session.ts',
].map((file) => path.join(REPO_ROOT, file));
