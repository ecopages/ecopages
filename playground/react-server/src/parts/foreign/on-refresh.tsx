import { anyone } from '@ecopages/core';
import { serverComponent } from '@ecopages/react/server';
import { z } from 'zod';
import { KitaBadge } from '../../controls/kita-badge.kita';
import { RefreshButton } from '../../controls/refresh-button';

/** Set by the check of a refresh for the render that follows it, so only a refresh renders the Kita Component. */
let refreshing = false;

export const ForeignOnRefresh = serverComponent({
	input: z.object({}),
	refresh: { middleware: [anyone], check: () => void (refreshing = true) },
	render: () => {
		const showForeign = refreshing;
		refreshing = false;
		return (
			<section>
				<RefreshButton />
				{showForeign ? <KitaBadge testId="foreign-refresh" /> : null}
			</section>
		);
	},
});
