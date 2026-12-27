import { useState } from 'react';
import { LiveStock } from '../parts/live-stock';
import { TryAgain } from './try-again';

export function ProductSwitch() {
	const [productId, setProductId] = useState('1');
	return (
		<>
			{['1', '2', '3'].map((id) => (
				<button key={id} type="button" onClick={() => setProductId(id)}>
					Product {id}
				</button>
			))}
			<TryAgain>
				<LiveStock productId={productId} />
			</TryAgain>
		</>
	);
}
