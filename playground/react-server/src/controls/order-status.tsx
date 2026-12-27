import { orderStatus } from 'playground-react-server-shared/orders';
import { useState } from 'react';

export function OrderStatus() {
	const [answer, setAnswer] = useState('');
	return (
		<p>
			<button
				type="button"
				onClick={() =>
					void orderStatus({ order: 7 }).then(
						(value) => setAnswer(JSON.stringify(value)),
						(error: unknown) => setAnswer(String(error)),
					)
				}
			>
				Order status
			</button>{' '}
			<output data-testid="order-status">{answer}</output>
		</p>
	);
}
