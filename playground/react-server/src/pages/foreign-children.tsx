import { eco } from '@ecopages/core';
import { Counter } from '../controls/counter';
import { KitaBadge } from '../controls/kita-badge.kita';
import { Frame } from '../parts/frame';

export default eco.page({
	cache: 'dynamic',
	metadata: () => ({ title: 'A Kita Component as children', description: 'Server parts and functions' }),
	render: () => (
		<Frame title="Kita as children">
			<KitaBadge testId="foreign-child" />
			<Counter testId="slot-counter" />
		</Frame>
	),
});
