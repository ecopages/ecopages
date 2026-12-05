import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';

export const REPO_ROOT = fileSystem.realpath(path.fromFileUrl(new URL('../../../../', import.meta.url)));

export const BROWSER_RUNTIME_MODULES = [
	'packages/browser-router/src/client/active-router.ts',
	'packages/core/src/router/client/navigation-coordinator.ts',
	'packages/core/src/client/navigation-scripts/registry.ts',
	'packages/core/src/hmr/client/hmr-session.ts',
	'packages/core/src/hmr/client/build-error-registry.ts',
	'packages/core/src/client/global-injector-runtime.ts',
	'packages/integrations/react/src/hydration/browser/page-runtime.ts',
	'packages/integrations/react/src/hydration/browser/island-runtime.ts',
].map((file) => path.join(REPO_ROOT, file));
