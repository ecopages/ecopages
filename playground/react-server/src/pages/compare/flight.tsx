import { eco } from '@ecopages/core';
import { CompareFlightPart } from '../../parts/compare-flight-part';

export default eco.page({
	cache: 'dynamic',
	stream: true,
	metadata: () => ({ title: 'Compare', description: 'Server parts and functions' }),
	render: () => <CompareFlightPart productId="2" />,
});
