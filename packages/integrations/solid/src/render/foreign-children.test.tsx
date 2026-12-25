import { eco, type EcoComponent } from '@ecopages/core';
import type { ComponentRenderInput } from '@ecopages/core/integration';
import { createTestAppConfig } from '@ecopages/testing';
import { createDeferredIntegrationPlugin } from '@ecopages/testing';
import type { JSX } from '@solidjs/web';
import { createContext, createMemo, Loading, useContext } from 'solid-js';
import { describe, expect, it } from 'vitest';
import { EcoEmbed } from '../eco-embed.ts';
import { SolidRenderer } from './solid-renderer.ts';

const Box = eco.component<{ label?: string; children?: unknown }, string>({
	identity: { id: 'box', file: 'components/box.deferred.tsx', integration: 'deferred' },
	integration: 'deferred',
	render: () => '',
});

async function render(view: () => JSX.Element): Promise<{ html: string; props: Record<string, unknown>[] }> {
	const props: Record<string, unknown>[] = [];
	const deferred = createDeferredIntegrationPlugin({
		renderComponent: async (input: ComponentRenderInput) => {
			props.push(input.props);
			return {
				html: `<div class="box">${input.children ?? ''}</div>`,
				canAttachAttributes: true,
				integrationName: 'deferred',
			};
		},
	});
	const renderer = new SolidRenderer({
		appConfig: await createTestAppConfig({ integrations: [deferred] }),
		assetResolver: { processDependencies: async () => [] } as never,
		resolvedIntegrationDependencies: [],
	});
	const component = eco.component<object, JSX.Element>({
		integration: 'solid',
		dependencies: { components: [Box as unknown as EcoComponent] },
		render: view,
	}) as unknown as EcoComponent;
	const { html } = await renderer.renderComponentWithForeignChildren({ component, props: {} });
	return { html, props };
}

const Slow = (props: { text: string }) => {
	const text = createMemo(async () => {
		await new Promise((resolve) => setTimeout(resolve, 5));
		return props.text;
	});
	return <em>{text()}</em>;
};

describe('Foreign Children of a Solid Component', () => {
	it('passes their props and the HTML of their Solid children to the owner', async () => {
		const { html, props } = await render(() => (
			<main>
				<EcoEmbed component={Box} props={{ label: 'a & b' }}>
					<b>{'1 < 2'}</b>
				</EcoEmbed>
			</main>
		));

		expect(html).toBe('<main><div class="box"><b>1 &lt; 2</b></div></main>');
		expect(props[0]).toMatchObject({ label: 'a & b' });
	});

	it('gives nothing as children to one that has none', async () => {
		const { props } = await render(() => <EcoEmbed component={Box} props={{ label: 'alone' }} />);

		expect(props[0]).not.toHaveProperty('children');
	});

	it('waits for async content in the children', async () => {
		const { html } = await render(() => (
			<main>
				<EcoEmbed component={Box} props={{}}>
					<Slow text="late" />
				</EcoEmbed>
			</main>
		));

		expect(html).toBe('<main><div class="box"><em>late</em></div></main>');
	});

	it('resolves a Foreign Child in the children of another', async () => {
		const { html } = await render(() => (
			<EcoEmbed component={Box} props={{}}>
				<p>
					<EcoEmbed component={Box} props={{}}>
						inner
					</EcoEmbed>
				</p>
			</EcoEmbed>
		));

		expect(html).toBe('<div class="box"><p><div class="box">inner</div></p></div>');
	});

	it('lets the children read the context around the Foreign Child', async () => {
		const Theme = createContext('light');
		const Reader = () => <i>{useContext(Theme)}</i>;

		const { html } = await render(() => (
			<Theme value="dark">
				<EcoEmbed component={Box} props={{}}>
					<Reader />
				</EcoEmbed>
			</Theme>
		));

		expect(html).toBe('<div class="box"><i>dark</i></div>');
	});

	it('explains that a <Loading> in the children cannot wait', async () => {
		await expect(
			render(() => (
				<EcoEmbed component={Box} props={{}}>
					<Loading fallback={<i>Wait</i>}>
						<Slow text="late" />
					</Loading>
				</EcoEmbed>
			)),
		).rejects.toThrow('Put the <Loading> around that Component instead');
	});
});
