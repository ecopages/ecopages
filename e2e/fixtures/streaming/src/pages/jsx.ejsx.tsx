/** @jsxImportSource @ecopages/jsx */
import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/ecopages-jsx/eco-embed';
import { Loading, type JsxRenderable } from '@ecopages/jsx';
import { Counter } from '../components/counter.react.tsx';
import { Tally } from '../components/tally.ejsx.tsx';
import { waitFor } from '../lib/gates.ts';

type Gate = string | string[] | undefined;

const Late = async ({ gate, name, children }: { gate: Gate; name: string; children: JsxRenderable }) => {
	await waitFor(gate, name);
	return <div data-testid={name}>{children}</div>;
};

const boundary = (gate: Gate, name: string, content: () => JsxRenderable) => {
	const Content = () => (
		<Late gate={gate} name={name}>
			{content()}
		</Late>
	);
	return (
		<Loading fallback={<p data-testid={`${name}-fallback`}>Loading {name}</p>}>
			<Content />
		</Loading>
	);
};

export default eco.page({
	cache: 'dynamic',
	stream: true,
	dependencies: { components: [Tally, Counter] },
	metadata: () => ({ title: 'Ecopages JSX', description: 'Ecopages JSX' }),
	render: ({ query }) => (
		<main>
			{boundary(query?.gate, 'element', () => (
				<Tally>{String(query?.visitor ?? 'nobody')}</Tally>
			))}
			{boundary(query?.gate, 'island', () => (
				<EcoEmbed component={Counter} props={{}} />
			))}
			<Tally>{boundary(query?.gate, 'child', () => 'Late child')}</Tally>
		</main>
	),
});
