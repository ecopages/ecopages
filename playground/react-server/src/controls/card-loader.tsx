import { useState, type ReactNode } from 'react';
import { loadCard } from '../functions/card';

export function CardLoader() {
	const [cards, setCards] = useState<ReactNode[]>([]);
	const load = async () => {
		const card = await loadCard({ id: String((cards.length % 3) + 1) });
		setCards((current) => [...current, <div key={current.length}>{card}</div>]);
	};
	return (
		<>
			<button type="button" onClick={() => void load()}>
				Load a card
			</button>
			{cards}
		</>
	);
}
