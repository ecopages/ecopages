import { eco } from '@ecopages/core';
import { ForeignLoader } from '../controls/foreign-loader';
import { ForeignOnRefresh } from '../parts/foreign/on-refresh';

export default eco.page({
	cache: 'dynamic',
	metadata: () => ({ title: 'A Kita Component from a request', description: 'Server parts and functions' }),
	render: () => (
		<>
			<ForeignOnRefresh />
			<ForeignLoader />
		</>
	),
});
