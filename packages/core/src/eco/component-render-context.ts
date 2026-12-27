import { AsyncLocalStorage } from 'node:async_hooks';
import type { EcoComponent, ForeignChildRuntime as ForeignChildRuntimeContract } from '../types/contracts.ts';
import { getComponentIdentity } from './component-identity.ts';
import { getResolvedLazyTriggers } from './component-internal-state.ts';
import { isThenable, stampContent } from './component-render-output.ts';
import {
	type ContentWrapper,
	createTriggerRoot,
	placeLazyTriggers,
	warnNoTriggerElement,
	warnSharedTriggerRoot,
	wrapMarkup,
} from './lazy-trigger-root.ts';

export type ForeignChildInterceptionResult = Awaited<ReturnType<ForeignChildRuntimeContract['interceptForeignChild']>>;
export type ForeignChildInterceptionInput = Parameters<ForeignChildRuntimeContract['interceptForeignChild']>[0];
export type { ForeignChildRuntime } from '../types/contracts.ts';

type ForeignChildRenderInput = {
	component: EcoComponent;
	props: Record<string, unknown>;
	targetIntegration?: string;
};

/**
 * Puts an element around what a Component rendered, in the form its framework renders, or returns `content` itself when
 * no form of it works wherever the Component is used.
 */
export type WrapContent = (content: unknown, element: ContentWrapper) => unknown;

/**
 * Render-context-aware runtime that delegates foreign-child interception.
 */
class ContextualComponentRenderRuntime {
	private readonly context: ComponentRenderContext;

	constructor(context: ComponentRenderContext) {
		this.context = context;
	}

	private applyForeignChildInterceptionResult(
		result: Exclude<ForeignChildInterceptionResult, undefined>,
	): ForeignChildInterceptionResult {
		if (result.kind === 'resolved') {
			return result;
		}

		return result.props ? result : undefined;
	}

	/**
	 * Resolves one foreign-child interception through the active runtime.
	 *
	 * The runtime may choose inline rendering or immediate resolved output.
	 */
	interceptForeignChild(
		input: ForeignChildRenderInput,
	): Promise<ForeignChildInterceptionResult> | ForeignChildInterceptionResult {
		const foreignChildRuntimeInput = {
			currentIntegration: this.context.currentIntegration,
			targetIntegration: input.targetIntegration,
			component: input.component,
			props: input.props,
		} satisfies ForeignChildInterceptionInput;

		const interception = this.context.foreignChildRuntime?.interceptForeignChild(foreignChildRuntimeInput);
		if (isThenable<ForeignChildInterceptionResult>(interception)) {
			return Promise.resolve(interception).then((result) =>
				result === undefined ? undefined : this.applyForeignChildInterceptionResult(result),
			);
		}

		return interception === undefined ? undefined : this.applyForeignChildInterceptionResult(interception);
	}
}

/**
 * Per-render state used while applying foreign-child interception and lazy triggers.
 */
export type ComponentRenderContext<TState extends object = object> = {
	currentIntegration: string;
	foreignChildRuntime?: ForeignChildRuntimeContract;
	/**
	 * State owned by the layer that opened this render.
	 *
	 * @remarks
	 * Keeping this generic lets Eco scope renders without importing route-renderer types.
	 */
	renderState?: TState;
	interceptForeignChild(
		input: ForeignChildRenderInput,
	): Promise<ForeignChildInterceptionResult> | ForeignChildInterceptionResult;
	/** How the current Integration wraps content; without it, a string is markup. */
	wrapContent?: WrapContent;
};

/**
 * The active component render context of each async flow.
 *
 * @remarks
 * Module state: the renderer that opens a context and the Components that read it import one core, in development
 * as in production (`e2e/fixtures/module-identity` pins it), so they share this module.
 */
const componentRenderContextStorage = new AsyncLocalStorage<ComponentRenderContext<object>>();

/**
 * Returns the current component render context, if one is active.
 *
 * @returns Active render context or `undefined` outside render execution.
 */
export function getComponentRenderContext<TState extends object = object>():
	ComponentRenderContext<TState> | undefined {
	return componentRenderContextStorage.getStore() as ComponentRenderContext<TState> | undefined;
}

/**
 * Runs foreign-child interception for one component render step.
 *
 * The active runtime may resolve the foreign child immediately or keep it inline.
 */
export function interceptForeignChild(
	input: ForeignChildRenderInput,
): Promise<ForeignChildInterceptionResult> | ForeignChildInterceptionResult {
	return getComponentRenderContext()?.interceptForeignChild(input);
}

function isEmptyContent(content: unknown): boolean {
	return content === null || content === undefined || typeof content === 'boolean' || content === '';
}

function getTriggerRoot(
	component: EcoComponent,
): { triggerId: string; file: string; root: ContentWrapper } | undefined {
	const triggerId = getResolvedLazyTriggers(component.config)?.[0]?.triggerId;
	if (!triggerId) return undefined;
	const file = getComponentIdentity(component)?.file ?? 'a Component with no file';
	return { triggerId, file, root: createTriggerRoot(triggerId, file) };
}

/**
 * Puts the lazy trigger of `component` on what its `render` returned.
 *
 * @remarks
 * Core stamps the shapes it can read, and has the current Integration wrap any other; {@link placeLazyTriggers} takes
 * the wrapper out of the finished markup. A Component that renders nothing has nothing to trigger from.
 *
 * @throws When no Integration can wrap content of an unknown shape, naming the file of the Component.
 */
export function finalizeComponentRender<T>(component: EcoComponent, content: T): T {
	const trigger = getTriggerRoot(component);
	if (!trigger) return content;

	const { triggerId, file, root } = trigger;
	const wrapContent = getComponentRenderContext()?.wrapContent;
	const finalize = (output: unknown): unknown => {
		if (isEmptyContent(output)) return output;
		const stamped = stampContent(output, triggerId, wrapContent === undefined);
		if (stamped.isTaken) warnSharedTriggerRoot(file);
		if (stamped.reachedElement) return stamped.content;
		if (wrapContent) {
			const wrapped = wrapContent(output, root);
			if (wrapped === output) warnNoTriggerElement(file);
			return wrapped;
		}
		if (typeof output === 'string') return wrapMarkup(output, root);
		throw new TypeError(
			`[ecopages] ${file} declares a lazy script, but rendered ${Object.prototype.toString.call(output)}, which cannot hold its trigger. Return an element.`,
		);
	};
	return (isThenable(content) ? content.then(finalize) : finalize(content)) as T;
}

/**
 * Puts the lazy trigger of `component` on its finished markup.
 *
 * @remarks
 * For a Component no `eco` factory made, such as the default export of an MDX file, whose output core first sees here.
 */
export function finalizeComponentMarkup(component: EcoComponent, html: string): string {
	const trigger = getTriggerRoot(component);
	return trigger ? placeLazyTriggers(wrapMarkup(html, trigger.root)) : html;
}

/**
 * Runs render work under a fresh component render context and returns the
 * resulting value.
 *
 * @param input Execution metadata for current integration and foreign-child policy.
 * @param render Async render function to execute inside the context.
 * @returns Render result value.
 */
export async function runWithComponentRenderContext<T, TState extends object = object>(
	input: {
		currentIntegration: string;
		foreignChildRuntime?: ForeignChildRuntimeContract;
		wrapContent?: WrapContent;
		renderState?: Partial<TState>;
	},
	render: () => Promise<T>,
): Promise<{ value: T }> {
	const parent = componentRenderContextStorage.getStore();
	const renderState =
		input.renderState === undefined ? parent?.renderState : { ...parent?.renderState, ...input.renderState };
	const context = {
		currentIntegration: input.currentIntegration,
		foreignChildRuntime: input.foreignChildRuntime,
		wrapContent: input.wrapContent,
		renderState,
	} as ComponentRenderContext<object>;
	const runtime = new ContextualComponentRenderRuntime(context);
	context.interceptForeignChild = (deferredInput: ForeignChildRenderInput) =>
		runtime.interceptForeignChild(deferredInput);

	const value = await componentRenderContextStorage.run(context, render);

	return {
		value,
	};
}
