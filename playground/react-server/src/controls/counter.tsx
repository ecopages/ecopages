import { useState } from 'react';

export function Counter({ testId = 'counter' }: { testId?: string }) {
	const [count, setCount] = useState(0);
	return (
		<button type="button" data-testid={testId} onClick={() => setCount(count + 1)}>
			Clicked {count} times
		</button>
	);
}
