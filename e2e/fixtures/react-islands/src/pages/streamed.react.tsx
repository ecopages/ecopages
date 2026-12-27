/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import { Suspense, use, type ReactNode } from 'react';
import { InteractionIsland } from '../components/interaction-island.react.tsx';
import { LoadIsland } from '../components/declared-islands.react.tsx';
import { waitFor } from '../lib/gates.ts';

type Gate = string | string[] | undefined;

const pending = new Map<string, Promise<void>>();

/** Suspends its boundary until the spec opens the gate `name`. */
function Gated({ request, name, children }: { request: Gate; name: string; children?: ReactNode }) {
	const key = `${request}:${name}`;
	let waiting = pending.get(key);
	if (!waiting) pending.set(key, (waiting = waitFor(request, name)));
	use(waiting);
	return children;
}

export default eco.page<object, ReactNode>({
	cache: 'dynamic',
	stream: true,
	metadata: () => ({ title: 'streamed', description: 'streamed' }),
	render: ({ query }) => (
		<main>
			<h1>streamed</h1>
			<InteractionIsland name="shell-waiting" />
			<LoadIsland name="shell-loaded" />
			<Suspense fallback={<p>late</p>}>
				<Gated request={query?.gate} name="content">
					<InteractionIsland name="late-waiting" />
				</Gated>
			</Suspense>
			<Suspense fallback={<p>end</p>}>
				<Gated request={query?.gate} name="end">
					<p>ended</p>
				</Gated>
			</Suspense>
		</main>
	),
});
