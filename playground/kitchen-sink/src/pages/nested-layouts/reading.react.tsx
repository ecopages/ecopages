/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { getPageTestId } from '@/data/primary-links';
import { ReadingLayout, NotebookLayout } from '@/layouts/notebook-layouts.react';
import { ReactPlaygroundLayout } from '@/layouts/react-playground-layout.react';

export default eco.page<{}, ReactNode>({
	layout: [
		ReactPlaygroundLayout,
		{ component: NotebookLayout, props: () => ({ section: 'Reading' }) },
		{ component: ReadingLayout, props: () => ({ minutes: 4 }) },
	],
	metadata: () => ({
		title: 'Nested Layouts: reading',
		description: 'A React Page in a shared outer Layout and a reading Layout.',
	}),
	render: () => (
		<div className="page" data-testid={getPageTestId('/nested-layouts/reading')}>
			<header className="page-header">
				<h1 className="page-title">Nested Layouts: reading</h1>
				<p className="page-lead">
					Write a note above, then open Editing. The outer Layout keeps the note, and the inner Layout
					changes. Each Layout gets props of its own.
				</p>
			</header>
		</div>
	),
});
