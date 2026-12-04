import { useState } from 'react';

export const LABEL = 'Presses';

export function LabeledClicker() {
	const [presses, setPresses] = useState(0);
	return (
		<button type="button" data-testid="labeled-clicker" onClick={() => setPresses(presses + 1)}>
			{LABEL} {presses}
		</button>
	);
}
