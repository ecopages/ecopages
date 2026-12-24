import { eco } from '@ecopages/core';
import { Counter } from '../components/counter';
import '../utils/init-analytics';

/** Imports a module only for its side effect. */
export default eco.page({
	metadata: () => ({ title: 'Side effect', description: 'A side-effect import on a hydrated Page.' }),
	render: () => <Counter label="side-effect" />,
});
