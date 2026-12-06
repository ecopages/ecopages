import { eco } from '@ecopages/core';
import { HttpError } from '@ecopages/core/errors';
import { describeState } from '../lib/state.server';

export default eco.page<{ state: string }>({
	cache: 'dynamic',
	props: async () => ({ state: JSON.stringify(describeState('dynamic', HttpError)) }),
	render: ({ state }) => <pre id="state">{state}</pre>,
});
