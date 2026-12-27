import { eco } from '@ecopages/core';
import { CaseLayout } from '../layouts/case-layout';
import { LibraryBox } from '../parts/library-box';

export default eco.page({
	cache: 'dynamic',
	layout: {
		component: CaseLayout,
		props: () => ({
			look: 'both buttons come from a file that starts with the use client line, as libraries ship them. One of them is a memo component.',
		}),
	},
	metadata: () => ({ title: 'A library with use client', description: 'Server parts and functions' }),
	render: () => (
		<>
			<h1>A library with use client</h1>
			<LibraryBox />
		</>
	),
});
