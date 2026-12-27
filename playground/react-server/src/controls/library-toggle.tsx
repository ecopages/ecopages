'use client';

import { memo, useState } from 'react';

function Toggle({ label }: { label: string }) {
	const [on, setOn] = useState(false);
	return (
		<button type="button" data-testid={`toggle-${label}`} onClick={() => setOn(!on)}>
			{label} is {on ? 'on' : 'off'}
		</button>
	);
}

export { Toggle };
export const MemoToggle = memo(Toggle);
