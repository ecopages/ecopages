import { eco } from '@ecopages/core';
import { BarrelView } from '../components/index.ts';

export default eco.page({
	cache: 'dynamic',
	render: () => <BarrelView />,
});
