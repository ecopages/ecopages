import { eco } from '@ecopages/core';
import { ForeignWithIsland } from '../parts/foreign/with-island';

export default eco.page({
	cache: 'dynamic',
	metadata: () => ({ title: 'A Kita Component beside an island', description: 'Server parts and functions' }),
	render: () => <ForeignWithIsland />,
});
