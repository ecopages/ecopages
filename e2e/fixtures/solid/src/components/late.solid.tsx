/** @jsxImportSource @solidjs/web */
import type { JSX } from '@solidjs/web';
import { createMemo, Errored, Loading } from 'solid-js';
import { waitFor } from '../lib/gates.ts';

type Gate = string | string[] | undefined;

function Content(props: { name: string; gate: Gate; fails?: boolean; children?: JSX.Element }) {
	const text = createMemo(async () => {
		await waitFor(props.gate, props.name);
		if (props.fails && typeof window === 'undefined') throw new Error(`The ${props.name} service is down`);
		return `${props.name} from ${typeof window === 'undefined' ? 'server' : 'browser'} </script>`;
	});
	return (
		<div data-testid={props.name}>
			<p>{text()}</p>
			{props.children}
		</div>
	);
}

/** Shows `Loading <name>` until the gate `name` opens on the server. */
export function Late(props: { name: string; gate: Gate; fails?: boolean; children?: JSX.Element }) {
	return (
		<Errored fallback={(error) => <p data-testid={`${props.name}-error`}>{String(error())}</p>}>
			<Loading fallback={<p data-testid={`${props.name}-fallback`}>Loading {props.name}</p>}>
				<Content name={props.name} gate={props.gate} fails={props.fails}>
					{props.children}
				</Content>
			</Loading>
		</Errored>
	);
}
