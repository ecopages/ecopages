import { eco } from '@ecopages/core';
import { ForeignPlain } from '../parts/foreign/plain';

export default eco.page({
	cache: 'dynamic',
	metadata: () => ({ title: 'A Kita Component in a part', description: 'Server parts and functions' }),
	render: () => <ForeignPlain />,
});
