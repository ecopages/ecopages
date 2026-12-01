import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/ecopages-jsx/eco-embed';
import type { JsxRenderable } from '@ecopages/jsx';
import { renderToString } from '@ecopages/jsx/server';
import { describe, expect, it } from 'vitest';

const Panel = eco.component({
	integration: 'ecopages-jsx',
	render: ({ id, children }: { id: string; children?: JsxRenderable }) => <section id={id}>{children}</section>,
});

describe('Ecopages JSX EcoEmbed', () => {
	it('renders the embedded component with its props and children', () => {
		const html = renderToString(
			<main>
				<EcoEmbed component={Panel} props={{ id: 'outer' }}>
					<EcoEmbed component={Panel} props={{ id: 'inner' }}>
						Leaf
					</EcoEmbed>
				</EcoEmbed>
				<EcoEmbed component={Panel} props={{ id: 'empty' }} />
			</main>,
		);

		expect(html).toBe(
			'<main><section id="outer"><section id="inner">Leaf</section></section><section id="empty"></section></main>',
		);
	});
});
