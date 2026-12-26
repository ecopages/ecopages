import { serverComponent } from '@ecopages/react/server';
import { z } from 'zod';
import { KitaBadge } from '../../controls/kita-badge.kita';
import { Stepper } from '../../controls/stepper';

export const ForeignWithIsland = serverComponent({
	input: z.object({}),
	render: () => (
		<section>
			<Stepper label="foreign" />
			<KitaBadge testId="foreign-island" />
		</section>
	),
});
