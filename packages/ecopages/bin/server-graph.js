import { createRequire } from 'node:module';
import { path } from '@ecopages/file-system/path';

/**
 * Resolves the core module that runs the build from the app, so the build and the graph it emits share the core the
 * app installs; the CLI's own copy is used when the app does not resolve one.
 */
function resolveServerGraphModule() {
	try {
		const appRequire = createRequire(path.join(path.cwd(), 'package.json'));
		return path.toFileUrl(path.fromNative(appRequire.resolve('@ecopages/core/server-graph'))).href;
	} catch {
		return import.meta.resolve('@ecopages/core/server-graph');
	}
}

/**
 * Runs `ecopages build`, or `ecopages preview` without `--serve-only`, in this one process: emits the server graph
 * from the config the CLI chose, then runs the graph's `app.mjs` with the command's arguments (see
 * `runServerGraphCommand`).
 */
const { runServerGraphCommand } = await import(resolveServerGraphModule());
await runServerGraphCommand();
