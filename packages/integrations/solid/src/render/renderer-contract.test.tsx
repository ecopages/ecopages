import { eco, type EcoComponent } from '@ecopages/core';
import { createTestAppConfig } from '@ecopages/testing';
import { describeRendererContract } from '@ecopages/testing/renderer-contract';
import { Dynamic, type JSX } from '@solidjs/web';
import { For } from 'solid-js';
import type { Component } from 'solid-js';
import { SolidRenderer } from './solid-renderer.ts';

class TestRenderer extends SolidRenderer {
	protected override async getHtmlTemplate() {
		return eco.html<JSX.Element>({
			integration: 'solid',
			render: (props) => (
				<html>
					<head>
						<title>{props.metadata.title}</title>
					</head>
					<body>{props.children}</body>
				</html>
			),
		}) as never;
	}

	protected override async resolveDependencies() {
		return [];
	}
}

const { rootDir } = await createTestAppConfig();

describeRendererContract({
	name: 'solid',
	errorPrefix: 'Error rendering page',
	viewFile: `${rootDir}/src/views/contract.tsx`,
	createRenderer: async ({ integrations, processDependencies }) =>
		new TestRenderer({
			appConfig: await createTestAppConfig({ integrations }),
			assetResolver: { processDependencies } as never,
			resolvedIntegrationDependencies: [],
		}) as never,
	makeComponent: ({ tag, asLayout, acceptsChildren, config, embed = [] }) => {
		const render = (props: { text?: string; children?: JSX.Element }) => (
			<Dynamic component={tag as 'div'}>
				{props.text}
				{acceptsChildren && props.children}
				<For each={embed}>{(component) => <Dynamic component={component as unknown as Component} />}</For>
			</Dynamic>
		);
		const options = {
			integration: 'solid',
			identity: config?.identity,
			dependencies: { ...config?.dependencies, components: embed },
			render,
		};
		return (asLayout
			? eco.layout<JSX.Element>({
					...options,
					identity: { id: 'contract-layout', file: 'layouts/contract.tsx', integration: 'solid' },
				} as never)
			: eco.component(options)) as unknown as EcoComponent;
	},
	makeView: ({ text, layout, title = 'Contract', fail }) =>
		eco.page<object, JSX.Element>({
			integration: 'solid',
			layout: layout as never,
			metadata: () => ({ title, description: title }),
			render: () => {
				if (fail) throw new Error(fail);
				return <section>{text}</section>;
			},
		}) as unknown as EcoComponent,
});
