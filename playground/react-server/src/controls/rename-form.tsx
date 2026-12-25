import { ServerFunctionError } from '@ecopages/react-server/client';
import { useState } from 'react';
import { renameProduct, serverTime } from '../functions/product';
import { SignIn } from './sign-in';

const explain = (error: unknown): string =>
	error instanceof ServerFunctionError ? `${error.status} ${error.message}` : String(error);

export function RenameForm() {
	const [name, setName] = useState('Teapot');
	const [answer, setAnswer] = useState('');
	const run = (task: () => Promise<unknown>) => {
		task().then(
			(value) => setAnswer(JSON.stringify(value)),
			(error: unknown) => setAnswer(explain(error)),
		);
	};
	return (
		<div>
			<label>
				New name <input value={name} onChange={(event) => setName(event.target.value)} />
			</label>
			<button type="button" onClick={() => run(() => renameProduct({ id: '1', name }))}>
				Rename
			</button>
			<button type="button" onClick={() => run(() => serverTime())}>
				Server time
			</button>
			<SignIn />
			<output data-testid="answer">{answer}</output>
		</div>
	);
}
