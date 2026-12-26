import { eco } from '@ecopages/core';

/** A Kita Component without a script, for a React Html template and for the root of a React Page. */
export const Banner = eco.component<{ name: string }>({
	render: ({ name }) => <header data-testid={name}>{name as 'safe'}</header>,
});
