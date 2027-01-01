import { eco, type EcoComponent } from '@ecopages/core';
import type { ComponentRenderInput } from '@ecopages/core/integration';
import { createTestAppConfig } from '@ecopages/testing';
import { createDeferredIntegrationPlugin } from '@ecopages/testing';
import { type JSX, renderToString } from '@solidjs/web';
import { createContext, createMemo, createUniqueId, Loading, useContext } from 'solid-js';
import { describe, expect, it } from 'vitest';
import { EcoEmbed } from '../eco-embed.ts';
import { foreignSubtree, openForeignSubtree } from '../solid-internals/server-markup.ts';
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
	const { html } = await renderer.renderComponentWithForeignChildren({ component, props: {}, hydrates: true });
	return { html, props };
}

const Slow = (props: { text: string }) => {
	const text = createMemo(async () => {
		await new Promise((resolve) => setTimeout(resolve, 5));
		return props.text;
	});
	return <em>{text()}</em>;
};

const Field = () => <input id={createUniqueId()} />;

const readIds = (html: string) => [...html.matchAll(/ id="?([^" >]+)/g)].map(([, id]) => id);

describe('Foreign Children of a Solid Component', () => {
	it('gives their children ids no other place of the document has', async () => {
		const view = () => (
			<main>
				<EcoEmbed component={Box} props={{}}>
					<Field />
				</EcoEmbed>
				<EcoEmbed component={Box} props={{}}>
					<Field />
				</EcoEmbed>
				<Field />
			</main>
		);

		const ids = [...readIds((await render(view)).html), ...readIds((await render(view)).html)];

		expect(ids).toHaveLength(6);
		expect(new Set(ids).size).toBe(6);
	});

	it('gives the children of a tree that hydrates ids of their own, and takes none from the tree', () => {
		const renderIds = (withChildren: boolean) => {
			const children: (() => string)[] = [];
			const after: string[] = [];
			const Tree = () => {
				for (let index = 0; index < 2; index++) {
					if (withChildren) children.push(openForeignSubtree(() => <Field />).readChildren);
					else foreignSubtree('');
				}
				after.push(createUniqueId());
				return <p />;
			};
			renderToString(() => <Tree />, { renderId: 'eco-1-' });
			return { ids: children.flatMap((read) => readIds(read())), after };
		};

		const { ids, after } = renderIds(true);

		expect(new Set([...ids, ...after]).size).toBe(3);
		expect(ids.every((id) => id!.startsWith('eco-1-'))).toBe(true);
		expect(after).toEqual(renderIds(false).after);
	});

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
