import { ServerFunctionError } from '@ecopages/react-server/client';
import { useState } from 'react';
import { failOnPurpose, neverAnswers, renameProduct } from '../functions/product';

const attempts: Record<string, () => Promise<unknown>> = {
	'Unknown function': async () => {
		const response = await fetch('/_eco/server/0000000000000000', { method: 'POST' });
		throw new ServerFunctionError(await response.text(), response.status);
	},
	'Not signed in': async () => {
		document.cookie = 'demo-user=; path=/; max-age=0';
		return await renameProduct({ id: '1', name: 'x' });
	},
	'Not an editor': async () => {
		document.cookie = 'demo-user=ben.customer; path=/; samesite=lax';
		return await renameProduct({ id: '1', name: 'x' });
	},
	'Invalid input': async () => {
		document.cookie = 'demo-user=ana.editor; path=/; samesite=lax';
		return await renameProduct({ id: '1', name: '' });
	},
	'Body too large': async () => {
		document.cookie = 'demo-user=ana.editor; path=/; samesite=lax';
		return await renameProduct({ id: '1', name: 'x'.repeat(200_000) });
	},
	'Error on the server': () => failOnPurpose(),
	'Takes too long': () => neverAnswers(),
};

export function GateButtons() {
	const [answers, setAnswers] = useState<Record<string, string>>({});
	const attempt = async (name: string) => {
		const answer = await attempts[name]().then(
			() => 'accepted, which is wrong',
			(error: unknown) =>
				error instanceof ServerFunctionError ? `${error.status} ${error.message}` : String(error),
		);
		setAnswers((current) => ({ ...current, [name]: answer }));
	};
	return (
		<ul>
			{Object.keys(attempts).map((name) => (
				<li key={name}>
					<button type="button" onClick={() => void attempt(name)}>
						{name}
					</button>{' '}
					<output data-testid={name}>{answers[name]}</output>
				</li>
			))}
		</ul>
	);
}
