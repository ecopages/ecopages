import { createApp } from '@ecopages/core/create-app';
import { HttpError } from '@ecopages/core/errors';
import * as api from './src/handlers/api';
import { adminGroup } from './src/handlers/admin';
import * as streaming from './src/handlers/streaming';
import { releaseNotes } from './src/data/demo-data';
import { chatRoomWebsocket } from './src/handlers/ws-chat-room';
import ExplicitTeamView from './src/views/explicit-team-view.kita.tsx';
import ExplicitReactIslandView from './src/views/explicit-react-island.kita.tsx';
import LatestReleaseView from './src/views/latest-release-view.kita.tsx';
import PackageReactView from '@ecopages/testing/kitchen-sink/react-view';
import InstalledReactView from 'installed-views-fixture/react-view';

const isE2ERun = process.env.ECOPAGES_CROSS_INTEGRATION_E2E === 'true';

export const app = await createApp({
	serverOptions: isE2ERun ? { idleTimeout: 255 } : undefined,
});

/**
 * Register the room-based WebSocket chat handler.
 *
 * @remarks
 * One definition matches every room id. The adapter resolves `params.roomId`
 * per connection and the handler uses `context()` to build the typed
 * per-connection state. This demonstrates the long-term scalable pattern: a
 * single entry point supports effectively infinite rooms.
 *
 * The framework handles the HTTP→WebSocket upgrade implicitly. No manual GET
 * route registration is required.
 */
app.websocket(chatRoomWebsocket);

app.get('/explicit/team', async (ctx) => {
	return await ctx.render(ExplicitTeamView);
})
	.get('/explicit/react-island', async (ctx) => {
		return await ctx.render(ExplicitReactIslandView);
	})
	.get('/explicit/package-react-view', async (ctx) => {
		return await ctx.render(PackageReactView);
	})
	.get('/explicit/installed-react-view', async (ctx) => {
		return await ctx.render(InstalledReactView);
	})
	.get('/latest', async (ctx) => {
		const latestRelease = releaseNotes[releaseNotes.length - 1]!;
		return await ctx.render(LatestReleaseView, {
			release: latestRelease,
		});
	})
	.add(api.ping)
	.add(api.echo)
	.add(api.catalog)
	.add(api.search)
	.add(streaming.release)
	.add(streaming.gate)
	.group(adminGroup);

app.onError((error, ctx) => {
	if (error instanceof HttpError) {
		return ctx.json(error.toJSON(), { status: error.status, headers: { 'x-error-handler': 'app.onError' } });
	}

	console.error('Unexpected error:', error);
	return ctx.json({ error: 'Internal Server Error' }, { status: 500 });
});

await app.start();
