/** @jsxImportSource react */
import './styled-partial.css';
import { eco } from '@ecopages/core';
import { useState } from 'react';

export const StyledPartial = eco.component({
	island: true,
	render: () => {
		const [count, setCount] = useState(0);
		return (
			<button
				className="styled-partial"
				data-testid="partial-react-counter"
				type="button"
				onClick={() => setCount(count + 1)}
			>
				React partial: {count}
			</button>
		);
	},
});
