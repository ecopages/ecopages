import { getRouterState, type RouterState } from './router-state.ts';

/**
 * Gives a Component the client router's navigate function and state.
 *
 * @remarks
 * The `node` export condition selects the server's version, `use-router-server.ts`.
 *
 * @throws In the browser, where no client router runs, such as with `router: false`
 */
export const useRouter = (): RouterState => {
	const state = getRouterState();
	if (!state) {
		throw new Error(
			'useRouter() found no client router. Call it in a Solid Page or Layout that hydrates, not in an Island, and without `router: false` in solidPlugin().',
		);
	}
	return state;
};
