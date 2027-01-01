import type { EcoComponent, EcoComponentConfig, ResolvedLazyTrigger } from '../../../types/contracts.ts';
import type { PageClientPlan, PageClientPlanIslandEntry } from '../../../types/contracts.ts';
import type { AssetDefinition } from '../../../assets/asset-processing-service/index.ts';
import { getComponentIdentity } from '../../../eco/component-identity.ts';
import { getPendingLazyClientAssets, getResolvedLazyTriggers } from '../../../eco/component-internal-state.ts';
import {
	type ComponentGraphRoot,
	type PreparedComponentGraph,
	type PreparedComponentGraphNode,
	createPreparedComponentGraphBuilder,
	computeForeignDescendantMap,
} from './component-graph.ts';

export type {
	IslandClientAssets,
	PageClientPlan,
	PageClientPlanIslandEntry,
	PageClientBrowserAssets,
	PageClientBuildEntry,
} from '../../../types/contracts.ts';

type PlanGraph = {
	currentIntegrationName: string;
	nodes: ReadonlyArray<PreparedComponentGraphNode>;
	nodesByComponent: ReadonlyMap<object, ReadonlyArray<PreparedComponentGraphNode>>;
	foreignByIntegration: Map<string, Map<PreparedComponentGraphNode, boolean>>;
};

const planGraphs = new WeakMap<PageClientPlan, PlanGraph>();

/**
 * Whether `component`, or anything below it, belongs to an Integration other than `integrationName`.
 *
 * @remarks
 * One plan answers for any renderer: a nested renderer asks the page owner's plan about its own
 * Integration instead of building a plan of its own. Answers are memoized per Integration, and a
 * cycle is handled without losing foreign descendants reachable through it.
 */
function isForeignTo(graph: PlanGraph, component: object, integrationName: string): boolean {
	const candidates = graph.nodesByComponent.get(component);
	const node = candidates?.find((candidate) => candidate.integrationName === integrationName) ?? candidates?.[0];
	if (!node) {
		return false;
	}
	if (integrationName === graph.currentIntegrationName) {
		return node.foreignDescendant;
	}

	let memo = graph.foreignByIntegration.get(integrationName);
	if (!memo) {
		memo = computeForeignDescendantMap(graph.nodes, integrationName);
		graph.foreignByIntegration.set(integrationName, memo);
	}

	return memo.get(node) ?? false;
}

function collectPendingLazyClientEntries(
	config: EcoComponentConfig | undefined,
	lazyClientEntries: AssetDefinition[],
	lazyConfigs: EcoComponentConfig[],
	seenLazyKeys: Set<string>,
): void {
	const pendingAssets = getPendingLazyClientAssets(config);
	if (!pendingAssets?.length || !config) {
		return;
	}

	lazyConfigs.push(config);
	for (const pending of pendingAssets) {
		const lazyKey = pending.kind === 'script' ? pending.attributes?.['data-eco-lazy-key'] : undefined;
		const dedupeKey = lazyKey ?? JSON.stringify(pending);
		if (seenLazyKeys.has(dedupeKey)) {
			continue;
		}
		seenLazyKeys.add(dedupeKey);
		lazyClientEntries.push(pending);
	}
}

/**
 * The nodes the Html template or a Component of another Integration renders, itself or through Components of their own
 * Integration.
 *
 * @remarks
 * The tree of the Page does not reach them, and nothing hydrates the Html template. Whether the Component between them and the Page hydrates is known only when
 * it renders, since one that gets children does not, so an Island among them always counts as one.
 */
function collectNodesOutsidePageTree(
	graph: PreparedComponentGraph,
	getNode: (component: object, integrationName: string) => PreparedComponentGraphNode | undefined,
): ReadonlySet<PreparedComponentGraphNode | undefined> {
	const outside = new Set<PreparedComponentGraphNode | undefined>();
	const visit = (node: PreparedComponentGraphNode): void => {
		if (outside.has(node)) return;
		outside.add(node);
		for (const child of node.children) {
			if (child.integrationName === node.integrationName) visit(child);
		}
	};
	for (const event of graph.events) {
		const edge = event.type === 'component' ? event.node : event;
		if (edge.source !== 'html-template' && edge.integrationName === edge.parentIntegrationName) continue;
		const node = getNode(edge.component, edge.integrationName);
		if (node) visit(node);
	}
	return outside;
}

/**
 * Walks the declared component graph once and returns every client entry for the page.
 *
 * @remarks
 * Each component is prepared once per effective Integration owner. An island is a property of an
 * edge: repeat visits still record the parent and owner context, so shared components retain the
 * correct plan when their inherited owner differs along two paths.
 */
export function collectPageClientPlan(roots: ComponentGraphRoot[], currentIntegrationName: string): PageClientPlan {
	const graphBuilder = createPreparedComponentGraphBuilder(currentIntegrationName);
	graphBuilder.addRoots(roots);
	return collectPageClientPlanFromGraph(graphBuilder.getGraph());
}

/**
 * @remarks
 * A `partial` graph has no Page tree that hydrates its Islands, so none is `declared` and each gets a root of its own.
 */
export function collectPageClientPlanFromGraph(graph: PreparedComponentGraph, partial?: true): PageClientPlan {
	const integrationNames = new Set<string>();
	const lazyTriggers: ResolvedLazyTrigger[] = [];
	const lazyClientEntries: AssetDefinition[] = [];
	const seenLazyKeys = new Set<string>();
	const lazyConfigs: EcoComponentConfig[] = [];
	const islandEntries: PageClientPlanIslandEntry[] = [];
	const sourceComponents: EcoComponent[] = [];
	const nodesByComponent = new Map<object, PreparedComponentGraphNode[]>();
	const islandsByComponent = new Map<object, Map<string, PageClientPlanIslandEntry>>();
	const sourceComponentSet = new Set<object>();
	const lazyConfigSet = new Set<EcoComponentConfig>();
	for (const node of graph.nodes) {
		const nodes = nodesByComponent.get(node.component) ?? [];
		nodes.push(node);
		nodesByComponent.set(node.component, nodes);
	}

	const getNode = (component: object, integrationName: string) =>
		nodesByComponent.get(component)?.find((node) => node.integrationName === integrationName);
	const outsidePageTree = collectNodesOutsidePageTree(graph, getNode);

	/**
	 * @remarks
	 * The Html template and a Layout render as document parts and never become Island Hosts. A Component that one of
	 * them declares is judged by its own edge.
	 */
	const recordIsland = (input: {
		component: EcoComponent;
		parentIntegrationName: string;
		integrationName: string;
		source?: ComponentGraphRoot['source'];
	}): void => {
		const { component, parentIntegrationName, integrationName, source } = input;
		const file = getComponentIdentity(component)?.file;
		const isForeign = integrationName !== parentIntegrationName;
		if (!file || source === 'html-template' || source === 'layout' || (!isForeign && !component.config?.island)) {
			return;
		}

		const islands = islandsByComponent.get(component) ?? new Map<string, PageClientPlanIslandEntry>();
		if (islands.has(integrationName)) return;
		const entry: PageClientPlanIslandEntry = { component, file, integrationName };
		if (!partial && !outsidePageTree.has(getNode(component, integrationName))) entry.declared = true;
		islands.set(integrationName, entry);
		islandsByComponent.set(component, islands);
		islandEntries.push(entry);
	};

	for (const event of graph.events) {
		if (event.type === 'repeat') {
			recordIsland({ ...event, integrationName: event.integrationName });
			continue;
		}

		const { component, integrationName, parentIntegrationName, source } = event.node;
		integrationNames.add(integrationName);

		if (component.config && !lazyConfigSet.has(component.config)) {
			lazyConfigSet.add(component.config);
			const ownTriggers = getResolvedLazyTriggers(component.config);
			if (ownTriggers?.length) {
				lazyTriggers.push(...ownTriggers);
			}
			collectPendingLazyClientEntries(component.config, lazyClientEntries, lazyConfigs, seenLazyKeys);
		}

		if (event.node.componentFile && !sourceComponentSet.has(component)) {
			sourceComponentSet.add(component);
			sourceComponents.push(component);
		}
		recordIsland({ component, parentIntegrationName, integrationName, source });
	}

	const plan: PageClientPlan = {
		currentIntegrationName: graph.currentIntegrationName,
		integrationNames,
		lazyTriggers,
		lazyClientEntries,
		lazyConfigs,
		islandEntries,
		sourceComponents,
	};
	planGraphs.set(plan, {
		nodes: graph.nodes,
		nodesByComponent,
		foreignByIntegration: new Map(),
		currentIntegrationName: graph.currentIntegrationName,
	});
	return plan;
}

/**
 * Returns each integration that has at least one island file in the plan.
 */
export function uniqueIslandIntegrationNames(plan: PageClientPlan): string[] {
	const names = new Set<string>();
	for (const entry of plan.islandEntries) {
		names.add(entry.integrationName);
	}
	return [...names];
}

/**
 * Island files that `integrationName` should hydrate as Foreign Children.
 *
 * @remarks
 * `islandEntries` lists components whose Integration differs from their parent's, and those that declare
 * themselves an Island (`declared`), excluding the Html shell and Layouts. This returns the ones owned by
 * `integrationName`, also when it owns the page: such an island sits inside a component of another Integration,
 * which no page hydration reaches.
 */
export function selectHydrationIslandEntries(
	plan: Pick<PageClientPlan, 'islandEntries'>,
	integrationName: string,
): PageClientPlanIslandEntry[] {
	return plan.islandEntries.filter((entry) => entry.integrationName === integrationName);
}

/**
 * Returns whether the plan's declared graph includes `component` and every extra root.
 *
 * @remarks
 * A renderer asks {@link planHasForeignChildDescendants} only for components the plan walked;
 * anything else needs a plan of its own.
 */
export function planCoversComponents(
	plan: PageClientPlan,
	component: EcoComponent,
	foreignChildRoots?: ReadonlyArray<EcoComponent | Partial<EcoComponent>>,
): boolean {
	const graph = planGraphs.get(plan);
	if (!graph) {
		return false;
	}

	return [component, ...(foreignChildRoots ?? [])].every((entry) => graph.nodesByComponent.has(entry));
}

/**
 * Returns whether a component's declared subtree (plus optional extra roots) crosses integrations,
 * seen from the renderer of `integrationName`.
 */
export function planHasForeignChildDescendants(
	plan: PageClientPlan,
	component: EcoComponent,
	integrationName: string,
	foreignChildRoots?: ReadonlyArray<EcoComponent | Partial<EcoComponent>>,
): boolean {
	const graph = planGraphs.get(plan);
	if (!graph) {
		return false;
	}

	return [component, ...(foreignChildRoots ?? [])].some((entry) => isForeignTo(graph, entry, integrationName));
}
