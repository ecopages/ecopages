import { createSignal } from 'solid-js';
import { kitNote } from './kit-note.server.ts';

export function Meter(props: { name: string }) {
	const [reading, setReading] = createSignal(0);
	return (
		<button type="button" data-testid={props.name} onClick={() => setReading(reading() + 1)}>
			{props.name}: {reading()}
		</button>
	);
}

/** Server code in the module of a component, so the browser form has to leave it out. */
export const readKitNote = () => kitNote;
