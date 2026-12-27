import { serverComponent } from '@ecopages/react/server';
import { z } from 'zod';
import { LateStepper } from '../controls/late-stepper';
import { Stepper } from '../controls/stepper';
import { connection } from '../data/db';

export const IslandBox = serverComponent({
	input: z.object({}),
	render: () => (
		<section>
			<p>{connection}</p>
			<Stepper label="box" /> <LateStepper />
		</section>
	),
});
