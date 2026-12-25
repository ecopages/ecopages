import { serverComponent } from '@ecopages/react-server';
import { z } from 'zod';
import { connection } from '../data/db';

export const Frame = serverComponent({
	input: z.object({ title: z.string() }),
	render: ({ title }, { children }) => (
		<section data-testid="frame">
			<h2>{title}</h2>
			<p>{connection}</p>
			{children}
		</section>
	),
});
