import assert from 'node:assert/strict';
import { test } from 'vitest';
import type { EcoComponent, ResolvedLazyTrigger } from '../../../types/contracts.ts';
import { eco } from '../../../eco/eco.ts';
import { setPendingLazyClientAssets, setResolvedLazyTriggers } from '../../../eco/component-internal-state.ts';
import {
	collectPageClientPlan,
	planCoversComponents,
	planHasForeignChildDescendants,
	selectHydrationIslandEntries,
} from './page-client-plan.ts';

function createComponent(input: {
	integration?: string;
	file?: string;
	triggers?: ResolvedLazyTrigger[];
	children?: EcoComponent[];
}): EcoComponent {
	const component = {
		config: {
			integration: input.integration,
			identity: input.file
				? { id: input.file, file: input.file, integration: input.integration ?? 'react' }
				: undefined,
			dependencies: {
				components: input.children ?? [],
			},
		},
	} as EcoComponent;
	if (input.triggers) {
		setResolvedLazyTriggers(component.config!, input.triggers);
	}
	return component as EcoComponent;
}

test('collectPageClientPlan keeps only foreign-to-parent entries', () => {
	const trigger: ResolvedLazyTrigger = {
		triggerId: 'lazy-a',
		rules: [{ 'on:idle': { scripts: ['/lazy-a.js'] } }],
	};
	const island = createComponent({ integration: 'react', file: '/app/island.tsx' });
	const foreign = createComponent({ integration: 'lit', file: '/app/widget.ts' });
	const root = createComponent({
		integration: 'react',
		file: '/app/page.tsx',
		triggers: [trigger],
		children: [island, foreign],
	});

	const plan = collectPageClientPlan([{ component: root }], 'react');

	assert.deepEqual([...plan.integrationNames].sort(), ['lit', 'react']);
	assert.deepEqual(plan.lazyTriggers, [trigger]);
	assert.deepEqual(plan.lazyClientEntries, []);
	assert.deepEqual(plan.lazyConfigs, []);
	assert.deepEqual(
		plan.islandEntries.map((entry) => entry.file),
		['/app/widget.ts'],
	);
	assert.equal(planHasForeignChildDescendants(plan, root, 'react'), true);
	assert.equal(planHasForeignChildDescendants(plan, island, 'react'), false);
	assert.equal(planHasForeignChildDescendants(plan, island, 'react', [foreign]), true);
	assert.equal(planHasForeignChildDescendants(plan, island, 'react', [root]), true);
	assert.deepEqual(selectHydrationIslandEntries(plan, 'react'), []);
	assert.deepEqual(
		selectHydrationIslandEntries(plan, 'lit').map((entry) => entry.file),
		['/app/widget.ts'],
	);
});

test('collectPageClientPlan does not treat the Html shell as an island', () => {
	const button = createComponent({ integration: 'react', file: '/app/button.tsx' });
	const card = createComponent({ integration: 'react', file: '/app/card.tsx', children: [button] });
	const html = createComponent({ integration: 'react', file: '/app/html.tsx' });
	const page = createComponent({ integration: 'html-pages', file: '/app/page.html', children: [card] });
	const plan = collectPageClientPlan(
		[
			{ component: html, source: 'html-template' },
			{ component: page, source: 'page' },
		],
		'html-pages',
	);

	assert.deepEqual(
		plan.islandEntries.map((entry) => entry.file),
		['/app/card.tsx'],
	);
	assert.deepEqual(
		selectHydrationIslandEntries(plan, 'react').map((entry) => entry.file),
		['/app/card.tsx'],
	);
});

test('collectPageClientPlan counts an Island in the Html template, whichever Integration owns the Page', () => {
	const island = createComponent({ integration: 'react', file: '/app/island.tsx' });
	island.config!.island = true;
	const nav = createComponent({ integration: 'react', file: '/app/nav.tsx', children: [island] });
	const html = createComponent({ integration: 'react', file: '/app/html.tsx', children: [nav] });
	for (const integration of ['kitajs', 'react']) {
		const page = createComponent({ integration, file: '/app/page.tsx' });
		const plan = collectPageClientPlan(
			[
				{ component: html, source: 'html-template' },
				{ component: page, source: 'page' },
			],
			integration,
		);
		assert.deepEqual(plan.islandEntries, [
			{ component: island, file: '/app/island.tsx', integrationName: 'react' },
		]);
	}
});

test('selectHydrationIslandEntries hydrates only Foreign Children of a contributing integration', () => {
	const reactIsland = createComponent({ integration: 'react', file: '/app/island.tsx' });
	const page = createComponent({
		integration: 'kitajs',
		file: '/app/page.kita.tsx',
		children: [reactIsland],
	});
	const plan = collectPageClientPlan([{ component: page }], 'kitajs');

	assert.deepEqual(
		selectHydrationIslandEntries(plan, 'react').map((entry) => entry.file),
		['/app/island.tsx'],
	);
	assert.deepEqual(selectHydrationIslandEntries(plan, 'kitajs'), []);
});

test('selectHydrationIslandEntries hydrates an island of the page owner inside a component of another integration', () => {
	const island = createComponent({ integration: 'react', file: '/app/island.tsx' });
	const box = createComponent({ integration: 'kitajs', file: '/app/box.kita.tsx', children: [island] });
	const page = createComponent({ integration: 'react', file: '/app/page.tsx', children: [box] });
	const plan = collectPageClientPlan([{ component: page }], 'react');

	assert.deepEqual(
		selectHydrationIslandEntries(plan, 'react').map((entry) => entry.file),
		['/app/island.tsx'],
	);
});

test('collectPageClientPlan collects pending lazy client entries from the declared graph', () => {
	const lazyAsset = {
		kind: 'script' as const,
		source: 'content' as const,
		content: 'import "/app/lazy.ts";',
		attributes: { 'data-eco-lazy-key': 'lazy:1' },
	};
	const island = createComponent({ integration: 'react', file: '/app/island.tsx' });
	setPendingLazyClientAssets(island.config!, [lazyAsset]);
	const root = createComponent({
		integration: 'react',
		file: '/app/page.tsx',
		children: [island],
	});

	const plan = collectPageClientPlan([{ component: root }], 'react');

	assert.deepEqual(plan.lazyClientEntries, [lazyAsset]);
	assert.equal(plan.lazyConfigs.length, 1);
});

test('collectPageClientPlan lists a component as an island when only a later parent is foreign to it', () => {
	const button = createComponent({ integration: 'react', file: '/app/button.tsx' });
	const reactParent = createComponent({ integration: 'react', file: '/app/react-parent.tsx', children: [button] });
	const kitaParent = createComponent({ integration: 'kita', file: '/app/kita-parent.kita.tsx', children: [button] });

	for (const parents of [
		[reactParent, kitaParent],
		[kitaParent, reactParent],
	]) {
		const page = createComponent({ integration: 'kita', file: '/app/page.kita.tsx', children: parents });
		const plan = collectPageClientPlan([{ component: page }], 'kita');

		assert.deepEqual(plan.islandEntries.map((entry) => entry.file).sort(), [
			'/app/button.tsx',
			'/app/react-parent.tsx',
		]);
	}
});

test('collectPageClientPlan lists a component once when several foreign parents reach it', () => {
	const button = createComponent({ integration: 'react', file: '/app/button.tsx' });
	const firstParent = createComponent({ integration: 'kita', file: '/app/first.kita.tsx', children: [button] });
	const secondParent = createComponent({ integration: 'kita', file: '/app/second.kita.tsx', children: [button] });
	const page = createComponent({
		integration: 'lit',
		file: '/app/page.lit.ts',
		children: [firstParent, secondParent],
	});

	const plan = collectPageClientPlan([{ component: page }], 'lit');

	assert.deepEqual(
		plan.islandEntries.map((entry) => entry.file).filter((file) => file === '/app/button.tsx'),
		['/app/button.tsx'],
	);
});

test('a Kita Page hydrates a component under its config integration when its file belongs to Kita', () => {
	const child = {
		config: {
			integration: 'lit',
			identity: { id: 'child', file: '/app/child.tsx', integration: 'kitajs' },
			dependencies: { components: [] },
		},
	} as unknown as EcoComponent;
	const page = createComponent({ integration: 'kitajs', file: '/app/page.kita.tsx', children: [child] });

	const plan = collectPageClientPlan([{ component: page }], 'kitajs');

	assert.deepEqual(
		plan.islandEntries.map((entry) => [entry.file, entry.integrationName]),
		[['/app/child.tsx', 'lit']],
	);
	assert.deepEqual(
		selectHydrationIslandEntries(plan, 'lit').map((entry) => entry.file),
		['/app/child.tsx'],
	);
});

test('planHasForeignChildDescendants answers for the renderer asking, from the page owner plan', () => {
	const leaf = createComponent({ integration: 'react', file: '/app/leaf.tsx' });
	const kitaChild = createComponent({ integration: 'kitajs', file: '/app/child.kita.tsx' });
	const reactParent = createComponent({ integration: 'react', file: '/app/parent.tsx', children: [kitaChild] });
	const page = createComponent({
		integration: 'kitajs',
		file: '/app/page.kita.tsx',
		children: [leaf, reactParent],
	});

	const plan = collectPageClientPlan([{ component: page }], 'kitajs');

	assert.equal(planHasForeignChildDescendants(plan, leaf, 'react'), false);
	assert.equal(planHasForeignChildDescendants(plan, reactParent, 'react'), true);
	assert.equal(planHasForeignChildDescendants(plan, kitaChild, 'kitajs'), false);
	assert.equal(planHasForeignChildDescendants(plan, page, 'kitajs'), true);
	assert.equal(planCoversComponents(plan, leaf), true);
	assert.equal(planCoversComponents(plan, createComponent({ integration: 'react' })), false);
});

test('planHasForeignChildDescendants terminates on a cycle in the declared graph', () => {
	const first = createComponent({ integration: 'kitajs', file: '/app/first.kita.tsx' });
	const second = createComponent({ integration: 'kitajs', file: '/app/second.kita.tsx', children: [first] });
	first.config!.dependencies = { components: [second] };

	const plan = collectPageClientPlan([{ component: first }], 'kitajs');

	assert.equal(planHasForeignChildDescendants(plan, first, 'kitajs'), false);
});

test('planHasForeignChildDescendants follows the shared component owner context', () => {
	const child = createComponent({ integration: 'lit', file: '/app/child.ts' });
	const shared = createComponent({ children: [child] });
	const litParent = createComponent({ integration: 'lit', file: '/app/lit-parent.ts', children: [shared] });
	const reactParent = createComponent({ integration: 'react', file: '/app/react-parent.ts', children: [shared] });
	const plan = collectPageClientPlan([{ component: litParent }, { component: reactParent }], 'react');

	assert.equal(planHasForeignChildDescendants(plan, shared, 'lit'), false);
	assert.equal(planHasForeignChildDescendants(plan, shared, 'react'), true);
	assert.ok(plan.islandEntries.some((entry) => entry.file === '/app/child.ts' && entry.integrationName === 'lit'));
});

test('planHasForeignChildDescendants finds foreign leaves reachable through a cycle', () => {
	const foreign = createComponent({ integration: 'lit', file: '/app/foreign.ts' });
	const first = createComponent({ integration: 'react', file: '/app/first.ts' });
	const second = createComponent({ integration: 'react', file: '/app/second.ts', children: [first] });
	first.config!.dependencies = { components: [second, foreign] };
	const plan = collectPageClientPlan([{ component: first }], 'react');

	assert.equal(planHasForeignChildDescendants(plan, first, 'react'), true);
	assert.equal(planHasForeignChildDescendants(plan, second, 'react'), true);
});

test('collectPageClientPlan marks a declared Island only the tree of the Page renders', () => {
	const island = createComponent({ integration: 'react', file: '/app/island.tsx' });
	island.config!.island = true;
	const root = createComponent({ integration: 'react', file: '/app/page.tsx', children: [island] });

	const plan = collectPageClientPlan([{ component: root }], 'react');

	assert.deepEqual(plan.islandEntries, [
		{ component: island, file: '/app/island.tsx', integrationName: 'react', declared: true },
	]);
	assert.equal(planHasForeignChildDescendants(plan, root, 'react'), true);

	const card = createComponent({ integration: 'react', file: '/app/card.tsx', children: [island] });
	const kitaPage = createComponent({ integration: 'kitajs', file: '/app/page.kita.tsx', children: [card] });
	assert.deepEqual(collectPageClientPlan([{ component: kitaPage }], 'kitajs').islandEntries, [
		{ component: card, file: '/app/card.tsx', integrationName: 'react' },
		{ component: island, file: '/app/island.tsx', integrationName: 'react' },
	]);
	const box = createComponent({ integration: 'kitajs', file: '/app/box.kita.tsx', children: [island] });
	const mixed = createComponent({ integration: 'react', file: '/app/mixed.tsx', children: [island, box] });
	const [entry] = selectHydrationIslandEntries(collectPageClientPlan([{ component: mixed }], 'react'), 'react');
	assert.deepEqual(entry, { component: island, file: '/app/island.tsx', integrationName: 'react' });
});

function createPageWithLayout(layoutDependencies: EcoComponent[] = []) {
	const layout = eco.layout({
		integration: 'react',
		identity: { id: 'layout', file: '/app/layout.tsx', integration: 'react' },
		dependencies: { components: layoutDependencies },
		render: () => '',
	});
	const page = eco.page({
		integration: 'kitajs',
		identity: { id: 'page', file: '/app/page.kita.tsx', integration: 'kitajs' },
		layout,
		render: () => '',
	});

	return collectPageClientPlan(
		[
			{ component: layout, source: 'layout' },
			{ component: page, source: 'page' },
		],
		'kitajs',
	);
}

test('A React Layout around a Kita Page is not an island', () => {
	assert.deepEqual(createPageWithLayout().islandEntries, []);
});

test('collectPageClientPlan counts a declared Island inside a Layout of another Integration', () => {
	const island = createComponent({ integration: 'react', file: '/app/island.tsx' });
	island.config!.island = true;

	assert.deepEqual(createPageWithLayout([island]).islandEntries, [
		{ component: island, file: '/app/island.tsx', integrationName: 'react' },
	]);
});

test('collectPageClientPlan keeps the Island of a Layout that a Component in the Page tree also declares', () => {
	const card = createComponent({ integration: 'react', file: '/app/card.tsx' });
	const box = createComponent({ integration: 'kitajs', file: '/app/box.kita.tsx', children: [card] });
	const page = createComponent({ integration: 'kitajs', file: '/app/page.kita.tsx', children: [box] });

	const plan = collectPageClientPlan(
		[
			{ component: card, source: 'layout' },
			{ component: page, source: 'page' },
		],
		'kitajs',
	);

	assert.deepEqual(plan.islandEntries, [{ component: card, file: '/app/card.tsx', integrationName: 'react' }]);
});
