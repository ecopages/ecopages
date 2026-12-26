import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { loadForeign } from '../functions/foreign';

function Loader() {
	return (
		<button type="button" onClick={() => void loadForeign().catch(console.error)}>
			Load a Kita Component
		</button>
	);
}

export const ForeignLoader = eco.component<object, ReactNode>({ island: true, render: () => <Loader /> });
