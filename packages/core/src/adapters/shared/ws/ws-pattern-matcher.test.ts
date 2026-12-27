import { describe, expect, it } from 'vitest';
import { compileWebSocketRoutes, findWebSocketRoute } from './ws-pattern-matcher.ts';
import type { EcopagesWebSocketHandler } from '../../../types/contracts.ts';

describe('findWebSocketRoute', () => {
	it('returns the most specific matching handler', () => {
		const handlers = new Map<string, EcopagesWebSocketHandler>([
			['/ws/chat/:roomId', { onConnect: () => {} }],
			['/ws/chat/lobby', { onConnect: () => {} }],
		]);

		const match = findWebSocketRoute(compileWebSocketRoutes(handlers), '/ws/chat/lobby');
		expect(match?.kind).toBe('/ws/chat/lobby');
	});

	it('prefers a suffixed param to a bare one, whatever the registration order', () => {
		const handlers = new Map<string, EcopagesWebSocketHandler>([
			['/ws/:id', { onConnect: () => {} }],
			['/ws/:id.json', { onConnect: () => {} }],
			['/ws/lobby.json', { onConnect: () => {} }],
		]);
		const routes = compileWebSocketRoutes(handlers);

		expect(findWebSocketRoute(routes, '/ws/room.json')?.kind).toBe('/ws/:id.json');
		expect(findWebSocketRoute(routes, '/ws/lobby.json')?.kind).toBe('/ws/lobby.json');
	});

	it('compares patterns from left to right, as HTTP routes are', () => {
		const handlers = new Map<string, EcopagesWebSocketHandler>([
			['/:room/log/live', { onConnect: () => {} }],
			['/admin/:id/:view', { onConnect: () => {} }],
		]);
		const routes = compileWebSocketRoutes(handlers);

		expect(findWebSocketRoute(routes, '/admin/log/live')?.kind).toBe('/admin/:id/:view');
		expect(findWebSocketRoute(routes, '/lobby/log/live')?.kind).toBe('/:room/log/live');
	});

	it('resolves ties to the earliest registered pattern', () => {
		const first = { onConnect: () => {} };
		const second = { onConnect: () => {} };
		const handlers = new Map<string, EcopagesWebSocketHandler>([
			['/ws/:a/:b', first],
			['/ws/:x/:y', second],
		]);

		const match = findWebSocketRoute(compileWebSocketRoutes(handlers), '/ws/one/two');
		expect(match?.handler).toBe(first);
	});

	it('returns null when no pattern matches', () => {
		const handlers = new Map<string, EcopagesWebSocketHandler>([['/ws/chat/:roomId', { onConnect: () => {} }]]);
		expect(findWebSocketRoute(compileWebSocketRoutes(handlers), '/api/health')).toBeNull();
	});

	it('decodes route params before the handler receives them', () => {
		const handler = { onConnect: () => {} };
		const match = findWebSocketRoute(compileWebSocketRoutes(new Map([['/ws/:room', handler]])), '/ws/caf%C3%A9');

		expect(match?.params).toEqual({ room: 'café' });
	});
});
