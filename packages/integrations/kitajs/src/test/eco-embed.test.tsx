import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/kitajs/eco-embed';
import { describe, expect, it } from 'vitest';

const Panel = eco.component({
	integration: 'kitajs',
	render: ({ id, children }: { id: string; children?: JSX.Element }) => <section id={id}>{children}</section>,
});

describe('Kita EcoEmbed', () => {
	it('renders the embedded component with its props and children', async () => {
		const html = await (
			<main>
				<EcoEmbed component={Panel} props={{ id: 'outer' }}>
					<EcoEmbed component={Panel} props={{ id: 'inner' }}>
						Leaf
					</EcoEmbed>
				</EcoEmbed>
				<EcoEmbed component={Panel} props={{ id: 'empty' }} />
			</main>
		);

		expect(html).toBe(
			'<main><section id="outer"><section id="inner">Leaf</section></section><section id="empty"></section></main>',
		);
	});
});
