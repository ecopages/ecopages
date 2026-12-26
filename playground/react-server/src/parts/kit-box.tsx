import { serverComponent } from '@ecopages/react/server';
import { Panel, Toggle } from 'playground-react-server-kit';
import { z } from 'zod';

/** Renders a package whose modules import their own CSS. */
export const KitBox = serverComponent({
	input: z.object({}),
	render: async () => (
		<Panel>
			<Toggle />
		</Panel>
	),
});
