import { serverComponent } from '@ecopages/react/server';
import { z } from 'zod';
import { KitaBadge } from '../../controls/kita-badge.kita';

export const ForeignPlain = serverComponent({
	input: z.object({}),
	render: () => (
		<section>
			<KitaBadge testId="foreign-plain" />
		</section>
	),
});
