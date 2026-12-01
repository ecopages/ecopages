import { useState } from 'react';

const LABEL = 'Clicks';

export function Clicker() {
	const [clicks, setClicks] = useState(0);
	return (
		<button type="button" data-testid="clicker" onClick={() => setClicks(clicks + 1)}>
			{LABEL} {clicks}
		</button>
	);
}
