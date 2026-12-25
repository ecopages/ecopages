import { eco } from '@ecopages/core';
import { ComparePlainPart } from '../../parts/compare-plain-part';

export default eco.page({
	cache: 'dynamic',
	metadata: () => ({ title: 'Compare', description: 'Server parts and functions' }),
	render: () => <ComparePlainPart productId="2" />,
});
