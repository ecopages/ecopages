import { eco } from '@ecopages/core';
import { useState, type ReactNode } from 'react';
import { loadLazyCards } from '../functions/lazy';

function Loader() {
	const [cards, setCards] = useState<ReactNode>(null);
	return (
		<>
			<button type="button" onClick={() => void loadLazyCards().then(setCards)}>
				Load cards with lazy scripts
			</button>
			{cards}
		</>
	);
}

export const LazyLoader = eco.component<object, ReactNode>({ island: true, render: () => <Loader /> });
