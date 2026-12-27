import { describe, expect, expectTypeOf, it } from 'vitest';
import type { WebSocketDefinition, WebSocketPathParams } from '../../../types/contracts.ts';
import { defineWebSocket } from './define-websocket.ts';

describe('defineWebSocket', () => {
	it('returns the definition it is given', () => {
		const onMessage = () => {};
		const definition = defineWebSocket({ path: '/ws/echo', onMessage });

		expect(definition).toEqual({ path: '/ws/echo', onMessage });
	});

	it('types params from the path and the socket context from context()', () => {
		const definition = defineWebSocket({
			path: '/ws/chat/:roomId',
			maxMessageSize: 1024,
			async context({ params, search }) {
				expectTypeOf(params).toEqualTypeOf<{ roomId: string }>();
				const username = Array.isArray(search.username) ? search.username[0] : search.username;
				return { username: username ?? 'anonymous' };
			},
			onConnect(socket) {
				expectTypeOf(socket.params).toEqualTypeOf<{ roomId: string }>();
				expectTypeOf(socket.context).toEqualTypeOf<{ username: string }>();
			},
		});

		expectTypeOf(definition).toEqualTypeOf<WebSocketDefinition<'/ws/chat/:roomId', { username: string }>>();
		expectTypeOf(definition.maxMessageSize).toEqualTypeOf<number | undefined>();
	});

	it('types the socket context as undefined without context()', () => {
		defineWebSocket({
			path: '/ws/echo',
			onConnect(socket) {
				expectTypeOf(socket.context).toEqualTypeOf<undefined>();
				expectTypeOf(socket.params).toEqualTypeOf<{}>();
			},
		});
	});

	it('rejects a param the path does not capture', () => {
		defineWebSocket({
			path: '/ws/chat/:roomId',
			onConnect(socket) {
				expectTypeOf(socket.params).not.toHaveProperty('userId');
			},
		});
	});
});

describe('WebSocketPathParams', () => {
	it('captures each :name segment and drops a literal suffix', () => {
		expectTypeOf<WebSocketPathParams<'/ws/:org/:repo/:file.json'>>().toEqualTypeOf<{
			org: string;
			repo: string;
			file: string;
		}>();
	});

	it('captures nothing for a segment the router reads as a literal', () => {
		expectTypeOf<WebSocketPathParams<'/ws/:name./:...rest/:./:'>>().toEqualTypeOf<{}>();
	});

	it('falls back to a string record for a path typed as string', () => {
		expectTypeOf<WebSocketPathParams<string>>().toEqualTypeOf<Record<string, string>>();
	});
});
