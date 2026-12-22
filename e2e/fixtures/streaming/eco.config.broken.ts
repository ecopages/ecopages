import { defineConfig } from '@ecopages/core/config';
import { streamingPlugin } from './integration/streaming.plugin.ts';

export default defineConfig({
	rootDir: import.meta.dirname,
	srcDir: 'broken',
	integrations: [streamingPlugin()],
});
