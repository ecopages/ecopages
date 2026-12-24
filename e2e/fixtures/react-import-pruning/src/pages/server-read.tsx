import { readFileSync } from 'node:fs';
import { eco } from '@ecopages/core';
import { Counter } from '../components/counter';

function readPackageName(): string {
	return JSON.parse(readFileSync('package.json', 'utf8')).name;
}

/** Reads a file in `props` and hydrates with the result. */
export default eco.page({
	metadata: () => ({ title: 'Server read', description: 'A file read in props on a hydrated Page.' }),
	props: async () => ({ packageName: readPackageName() }),
	render: ({ packageName }) => <Counter label={packageName} />,
});
