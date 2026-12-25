/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { Banner } from '../components/banner.kita.tsx';

/** A Page whose root starts with a Component of another Integration. */
export default eco.page<object, ReactNode>({
	metadata: () => ({ title: 'banner', description: 'banner' }),
	render: () => (
		<>
			<Banner name="page-banner" />
			<main>
				<h1>banner</h1>
				<a href="/declared/">declared</a>
			</main>
		</>
	),
});
