import type { RouterState } from './router-state.ts';

const SERVER_ROUTER: RouterState = {
	navigate: (url) => {
		throw new Error(
			`useRouter().navigate('${url}') was called during server rendering. Call it in the browser, from an event handler or an effect.`,
		);
	},
	isNavigating: () => false,
};

/**
 * The server's `useRouter`: the state the browser hydrates with, in which no navigation is running.
 *
 * @remarks
 * `navigate` throws at once rather than return a rejected promise, which a caller that does not await it would leave
 * unhandled.
 */
export const useRouter = (): RouterState => SERVER_ROUTER;
