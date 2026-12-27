import { useContext } from 'react';
import { RouterContext, type RouterContextValue } from './context.ts';

const SERVER_ROUTER: RouterContextValue = {
	navigate: (url) => {
		throw new Error(
			`useRouter().navigate('${url}') was called during server rendering. Call it in the browser, from an event handler or an effect.`,
		);
	},
	isNavigating: false,
};

/**
 * The server's `useRouter`.
 *
 * @remarks
 * The server renders the Page without `EcoRouter`, so outside one it returns the state the browser hydrates with: no
 * navigation is running. `navigate` throws at once rather than return a rejected promise, which a caller that does not
 * await it would leave unhandled.
 */
export const useRouter = (): RouterContextValue => useContext(RouterContext) ?? SERVER_ROUTER;
