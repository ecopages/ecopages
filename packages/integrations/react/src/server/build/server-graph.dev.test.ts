import { expect, it } from 'vitest';
import { attachDevServerGraph } from '../../../../../core/src/build/server/dev-server-graph.test-helpers.ts';
import {
	createConfig,
	expectPage,
	inApp,
	render,
	SOURCES,
	useApp,
	write,
	type View,
} from './server-graph.test-helpers.ts';

useApp('development');

it(
	'renders packages, documents and islands in a server component in development, and what an edit of a server module changes',
	{ timeout: 30_000 },
	async () => {
		const graph = await attachDevServerGraph(await createConfig());
		const entry = inApp('src/view.tsx');
		await expectPage((await graph.importModule<{ View: View }>(entry)).View);

		write('src/row.tsx', SOURCES['src/row.tsx'].replace('<p>', '<p>Edited'));
		graph.markDirty([inApp('src/row.tsx')]);
		const { View } = await graph.importModule<{ View: View }>(entry);
		expect(await render(View)).toContain('Edited');

		write('src/notes.mdx', SOURCES['src/notes.mdx'].replace('# Notes', '# Changed notes'));
		graph.markDirty([inApp('src/notes.mdx')]);
		expect(await render((await graph.importModule<{ View: View }>(entry)).View)).toContain('Changed notes');
	},
);
