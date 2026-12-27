/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import { useState, type ReactNode } from 'react';

/**
 * A field React controls, whose island asks to keep what is typed while it loads.
 *
 * @remarks
 * React takes what a field holds when it hydrates as the value it knows, so `onChange` never hears of it.
 */
export const SearchIsland = eco.component<{ name: string }, ReactNode>({
	island: { 'on:interaction': 'focusin,input' },
	render: ({ name }) => {
		const [query, setQuery] = useState('');
		const [searched, setSearched] = useState('');
		return (
			<form
				onSubmit={(event) => {
					event.preventDefault();
					setSearched(query);
				}}
			>
				<label>
					{name}
					<input value={query} onInput={(event) => setQuery(event.currentTarget.value)} />
				</label>
				<output data-testid={name}>{searched}</output>
			</form>
		);
	},
});
