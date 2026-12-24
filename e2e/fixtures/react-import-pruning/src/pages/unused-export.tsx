import { eco } from '@ecopages/core';
import { Counter } from '../components/counter';
import { formatYear, readServerSecret } from '../utils/mixed-utils';

/** Renders one export of a module whose other export, used only in `props`, reads a file. */
export default eco.page({
	metadata: () => ({ title: 'Unused export', description: 'A module with a browser and a server export.' }),
	props: async () => ({ hasSecret: readServerSecret.length === 0 }),
	render: ({ hasSecret }) => (
		<>
			<p>{formatYear(new Date(0))}</p>
			<Counter label={hasSecret ? 'unused-export' : 'missing'} />
		</>
	),
});
