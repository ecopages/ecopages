import { defineConfig } from '@ecopages/core/config';
import { kitajsPlugin } from '@ecopages/kitajs';

export default defineConfig({
	rootDir: import.meta.dirname,
	/**
	 * @remarks
	 * The test loads the build in its own process, so the emitted modules must import the packages the test runs on:
	 * a standalone copy would load a second core, and native addons Windows keeps locked until the process exits.
	 */
	build: { standalone: false },
	integrations: [kitajsPlugin()],
});
