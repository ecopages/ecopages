import { eco } from '@ecopages/core';

/** Fails on the server, where alone it renders. */
export const FailingBadge = eco.component<{ children?: unknown }>({
	render: () => {
		throw new Error('The badge service is down');
	},
});
