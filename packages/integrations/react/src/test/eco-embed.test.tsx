import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/react/eco-embed';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

const Panel = eco.component({
	integration: 'react',
	render: ({ id, children }: { id: string; children?: ReactNode }) => <section id={id}>{children}</section>,
});

describe('React EcoEmbed', () => {
	it('renders the embedded component with its props and children', () => {
		const html = renderToStaticMarkup(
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
