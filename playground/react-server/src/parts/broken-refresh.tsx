import { anyone } from '@ecopages/core';
import { serverComponent } from '@ecopages/react/server';
import { z } from 'zod';
import { RefreshButton } from '../controls/refresh-button';

/** The check of every other request sets `failing` for the render that follows it, so trying again works. */
let requests = 0;
let failing = false;

function Lines({ fail }: { fail: boolean }) {
	if (fail) throw new Error('The lines could not be read.');
	return <p data-testid="broken-lines">Two lines</p>;
}

export const BrokenRefresh = serverComponent({
	input: z.object({}),
	refresh: { middleware: [anyone], check: () => void (failing = requests++ % 2 === 0) },
	render: () => {
		const fail = failing;
		failing = false;
		return (
			<section>
				<Lines fail={fail} />
				<RefreshButton />
			</section>
		);
	},
});
