import { eco } from '@ecopages/core';

export const FailingBadge = eco.component({
	render: () => {
		throw new Error('The badge service is down');
	},
});
