/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { getPageTestId } from '@/data/primary-links';
import { EditingLayout, NotebookLayout } from '@/layouts/notebook-layouts.react';
import { ReactPlaygroundLayout } from '@/layouts/react-playground-layout.react';

export default eco.page<{}, ReactNode>({
	layout: [
		ReactPlaygroundLayout,
		{ component: NotebookLayout, props: () => ({ section: 'Editing' }) },
		{ component: EditingLayout, props: () => ({ wordGoal: 500 }) },
	],
	metadata: () => ({
		title: 'Nested Layouts: editing',
		description: 'A React Page in a shared outer Layout and an editing Layout.',
	}),
	render: () => (
		<div className="page" data-testid={getPageTestId('/nested-layouts/editing')}>
			<header className="page-header">
				<h1 className="page-title">Nested Layouts: editing</h1>
				<p className="page-lead">
					A note you write in one Page stays when you follow the link to the other. The React router keeps a
					Layout mounted while both Pages use it in the same position, and a full page load starts it again.
				</p>
			</header>
		</div>
	),
});
