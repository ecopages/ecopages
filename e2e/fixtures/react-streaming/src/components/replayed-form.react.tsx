/** @jsxImportSource react */
import type { PageQuery } from '@ecopages/core';
import { useState } from 'react';
import { waitFor } from '../lib/gates.ts';
import { Slow } from './slow.react.tsx';

/** A form whose action is a function, which React replays when it was submitted before hydration. */
export function ReplayedForm({ query }: { query?: PageQuery }) {
	const [sent, setSent] = useState('nothing');
	return (
		<main>
			<form action={(data) => setSent(String(data.get('name')))}>
				<input name="name" defaultValue="Ada" />
				<button type="submit">Send</button>
			</form>
			<p data-testid="sent">Sent {sent}</p>
			<Slow name="form" after={waitFor(query?.gate, 'form')}>
				<p data-testid="form-content">Form content</p>
			</Slow>
		</main>
	);
}
