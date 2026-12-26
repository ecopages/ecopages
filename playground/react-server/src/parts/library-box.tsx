import { serverComponent } from '@ecopages/react/server';
import { z } from 'zod';
import { MemoToggle, Toggle } from '../controls/library-toggle';

export const LibraryBox = serverComponent({
	input: z.object({}),
	render: () => (
		<section>
			<Toggle label="light" /> <MemoToggle label="sound" />
		</section>
	),
});
