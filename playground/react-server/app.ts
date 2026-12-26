import { createApp } from '@ecopages/core/create-app';

const app = await createApp();

/** What `bench/measure.mjs` reads. It exists only when that script starts the server. */
if (process.env.DEMO_BENCH) {
	app.get('/bench/usage', () => {
		(globalThis as { gc?: () => void }).gc?.();
		return Response.json({
			cpu: process.cpuUsage(),
			memory: process.memoryUsage(),
			active: process.getActiveResourcesInfo().length,
		});
	});
}

await app.start();
