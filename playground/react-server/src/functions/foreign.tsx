import { anyone, serverFunction } from '@ecopages/react/server';
import { KitaBadge } from '../controls/kita-badge.kita';

export const loadForeign = serverFunction({
	middleware: [anyone],
	handler: () => (
		<section>
			<KitaBadge testId="foreign-function" />
		</section>
	),
});
