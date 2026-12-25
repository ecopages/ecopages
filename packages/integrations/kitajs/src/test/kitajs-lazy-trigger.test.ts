import { eco, type EcoComponent } from '@ecopages/core';
import { createDeferredIntegrationPlugin, createTestAppConfig } from '@ecopages/testing';
import { describe, expect, it, vi } from 'vitest';
import { setResolvedLazyTriggers } from '../../../../core/src/eco/component-internal-state.ts';
import { appLogger } from '../../../../core/src/global/app-logger.ts';
import { KitaRenderer } from '../kitajs-renderer.ts';

const Foreign = eco.component<object, string>({
	integration: 'deferred',
	identity: { id: 'foreign', file: 'src/foreign.tsx', integration: 'deferred' },
	render: () => '',
});

async function render(output: () => string): Promise<string> {
	const component = eco.component<object, string>({
		integration: 'kitajs',
		identity: { id: 'lazy', file: 'src/lazy.kita.tsx', integration: 'kitajs' },
		dependencies: { components: [Foreign] },
		render: output,
	});
	setResolvedLazyTriggers(component.config!, [{ triggerId: 't', rules: [] }]);
	const renderer = new KitaRenderer({
		appConfig: await createTestAppConfig({
			integrations: [
				createDeferredIntegrationPlugin({
					renderComponent: async () => ({
						html: '<eco-island style="display:contents"><b>x</b></eco-island>',
						canAttachAttributes: true,
						integrationName: 'deferred',
					}),
				}),
			],
		}),
		assetResolver: { processDependencies: async () => [] } as never,
		resolvedIntegrationDependencies: [],
	});
	return (await renderer.renderComponentWithForeignChildren({ component: component as EcoComponent, props: {} }))
		.html;
}

describe('a lazy script on a Kita Component', () => {
	it('puts its trigger on the first element', async () => {
		expect(await render(() => '<b>1</b><i>2</i>')).toBe('<b data-eco-trigger="t">1</b><i>2</i>');
	});

	it('puts its trigger on the element of a Foreign Child it renders, inside the host of an Island', async () => {
		expect(await render(() => Foreign({}) as string)).toBe(
			'<eco-island style="display:contents"><b data-eco-trigger="t">x</b></eco-island>',
		);
	});

	it('keeps text, and warns with the file that its script never loads', async () => {
		const warn = vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);

		expect(await render(() => 'text')).toBe('text');
		expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/src\/lazy\.kita\.tsx .*only text/));
	});
});
