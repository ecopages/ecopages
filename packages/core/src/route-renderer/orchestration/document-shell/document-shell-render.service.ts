import type {
	BaseIntegrationContext,
	ComponentRenderResult,
	EcoComponent,
	PageMetadataProps,
} from '../../../types/contracts.ts';
import type { InternalComponentRenderInput } from '../../../config/internal-types.ts';
import { getComponentRenderContext } from '../../../eco/component-render-context.ts';
import type { RouteRenderContextState } from '../foreign-child/render-session.ts';
import {
	LayoutChildrenNotRenderedError,
	type LayoutChildrenNotRenderedHandler,
} from './layout-children-not-rendered-error.ts';
import { getRouteDelivery } from '../streaming/route-delivery.ts';
import type { LateStream } from '../streaming/late-stream.ts';

export type DocumentShellLayoutInput = {
	component: EcoComponent;
	props?: Record<string, unknown>;
};

/** A Page inside its Layouts, as one component its Integration renders in one render. */
export type ComposedPage = {
	component: EcoComponent;
	props: Record<string, unknown>;
	/**
	 * Reads the markup of the render once its Foreign Subtrees are in it: the finished render, or the shell and then
	 * each late frame.
	 *
	 * @remarks
	 * Only the markup tells whether the Page is in it, since a Foreign Component gets its children rendered and may
	 * leave them out. An Integration marks the children it renders for one, and takes the marks out here.
	 *
	 * @returns The markup to send.
	 */
	readMarkup?(html: string): string;
	/** The error for the Layout that left out its children, asked once all markup was read. */
	findLayoutWithoutChildren?(): LayoutChildrenNotRenderedError | undefined;
};

type LayoutCompositionContext = DocumentShellRenderDependencies & {
	primaryComponent: EcoComponent;
	primaryProps: Record<string, unknown>;
	layouts: DocumentShellLayoutInput[];
	rendererCache: BaseIntegrationContext['rendererCache'];
};

export type DocumentShellComposeInput = {
	primaryComponent: EcoComponent;
	primaryProps: Record<string, unknown>;
	/** Components whose ownership graphs must join the foreign-child decision. */
	foreignChildRoots?: ReadonlyArray<EcoComponent | Partial<EcoComponent>>;
	layout?: DocumentShellLayoutInput;
	layouts?: DocumentShellLayoutInput[];
	/** Rendered in place of the Page and its Layouts. */
	composedPage?: ComposedPage;
	htmlTemplate: EcoComponent;
	documentProps: Record<string, unknown>;
};

export type DocumentShellPageRenderInput = {
	page: {
		component: EcoComponent;
		props: Record<string, unknown>;
	};
	/** Components whose ownership graphs must join the foreign-child decision. */
	foreignChildRoots?: ReadonlyArray<EcoComponent | Partial<EcoComponent>>;
	layout?: DocumentShellLayoutInput;
	layouts?: DocumentShellLayoutInput[];
	/** Rendered in place of the Page and its Layouts. */
	composedPage?: ComposedPage;
	htmlTemplate: EcoComponent;
	metadata: PageMetadataProps;
	pageProps: Record<string, unknown>;
	documentProps?: Record<string, unknown>;
	transformDocumentHtml?: (html: string) => string;
};

export type DocumentShellRenderDependencies = {
	renderComponentWithForeignChildren(
		input: InternalComponentRenderInput,
	): Promise<ComponentRenderResult & { lateStream?: LateStream }>;
	/** Reports a layout that rendered without its children. Throws when omitted. */
	onLayoutChildrenNotRendered?: LayoutChildrenNotRenderedHandler;
};

function resolveDocumentShellLayouts(
	input: Pick<DocumentShellComposeInput, 'layout' | 'layouts'>,
): DocumentShellLayoutInput[] {
	if (input.layouts && input.layouts.length > 0) {
		return input.layouts;
	}

	return input.layout ? [input.layout] : [];
}

/**
 * Marks where the `children` of a layout, or of the Html template of a streamed Page, start, so composition can tell
 * whether and when they are rendered.
 */
const LAYOUT_CHILDREN_MARKER = '<!--eco-layout-children-->';

/**
 * Keeps the late content of the renders inside `render` behind the markup that holds it, and returns that markup
 * without {@link LAYOUT_CHILDREN_MARKER}.
 *
 * @remarks
 * Late content of a render the document leaves out is dropped. `onMissing` runs once that is known: at once for
 * finished markup, and when the frames end for a streaming one.
 */
function placeInnerRenders(
	render: ComponentRenderResult & { lateStream?: LateStream },
	inner: readonly LateStream[],
	onMissing: () => void,
): string {
	const renderedInShell = render.html.includes(LAYOUT_CHILDREN_MARKER);
	if (render.lateStream) {
		render.lateStream.wrapChildren({ marker: LAYOUT_CHILDREN_MARKER, renderedInShell, inner, onMissing });
	} else if (!renderedInShell) {
		for (const stream of inner) stream.discard();
		onMissing();
	}
	return render.html.replaceAll(LAYOUT_CHILDREN_MARKER, '');
}

/** Takes the marks out of a composed Page and reports the Layout that dropped its children, when one did. */
function readComposedPage(
	render: ComponentRenderResult & { lateStream?: LateStream },
	composedPage: ComposedPage,
	onLayoutChildrenNotRendered: LayoutChildrenNotRenderedHandler | undefined,
): string {
	const delivery = getRouteDelivery();
	const read = (html: string) => composedPage.readMarkup?.(html) ?? html;
	const onEnd = () => {
		const error = delivery?.aborted ? undefined : composedPage.findLayoutWithoutChildren?.();
		if (!error) return;
		if (!onLayoutChildrenNotRendered) throw error;
		onLayoutChildrenNotRendered(error);
	};
	const html = read(render.html);
	if (render.lateStream) render.lateStream.readMarkup({ read, onEnd });
	else onEnd();
	return html;
}

/**
 * Default sequential string-child composition for document shell layers.
 *
 * @remarks
 * A layout whose output does not contain its children goes to `onLayoutChildrenNotRendered`, which throws by
 * default; when the handler returns, the layout's output is kept as it is and the late content of the renders
 * inside it is dropped. An aborted render reports none, since its Layout may have lost them with the content it
 * waited for. A streaming Layout may render its children in late content, so it is reported only once its
 * frames end without them.
 */
export async function composeSequentialLayoutChildren(
	context: LayoutCompositionContext,
	primaryHtml: string,
): Promise<string> {
	const delivery = getRouteDelivery();
	let children = primaryHtml;

	for (const layout of [...context.layouts].reverse()) {
		const inner = [...(delivery?.lateStreams ?? [])];
		const layoutRender = await context.renderComponentWithForeignChildren({
			component: layout.component,
			props: layout.props ?? {},
			children: `${LAYOUT_CHILDREN_MARKER}${children}`,
			integrationContext: { rendererCache: context.rendererCache },
			documentPart: 'layout',
		});
		children = placeInnerRenders(layoutRender, inner, () => {
			if (delivery?.aborted) return;
			const error = LayoutChildrenNotRenderedError.forLayout(layout.component, context.primaryComponent);
			if (!context.onLayoutChildrenNotRendered) throw error;
			context.onLayoutChildrenNotRendered(error);
		});
	}

	return children;
}

/**
 * Composes page or view content through optional layout and document shells.
 *
 * One execution-scoped renderer cache is threaded through every shell layer so
 * repeated foreign delegation reuses initialized renderers within one render pass.
 */
export async function composeDocumentShell(
	dependencies: DocumentShellRenderDependencies,
	input: DocumentShellComposeInput,
): Promise<{ documentHtml: string }> {
	const rendererCache = (getComponentRenderContext<RouteRenderContextState>()?.renderState?.session?.rendererCache ??
		new Map<string, unknown>()) as BaseIntegrationContext['rendererCache'];
	const layouts = resolveDocumentShellLayouts(input);
	const composeContext = {
		primaryComponent: input.primaryComponent,
		primaryProps: input.primaryProps,
		layouts,
		rendererCache,
		renderComponentWithForeignChildren: dependencies.renderComponentWithForeignChildren,
		onLayoutChildrenNotRendered: dependencies.onLayoutChildrenNotRendered,
	};
	const { composedPage } = input;
	const primary = composedPage
		? { ...composedPage, composes: [input.primaryComponent, ...layouts.map((layout) => layout.component)] }
		: { component: input.primaryComponent, props: input.primaryProps };
	const primaryRender = await dependencies.renderComponentWithForeignChildren({
		...primary,
		foreignChildRoots: input.foreignChildRoots,
		integrationContext: { rendererCache },
		documentPart: 'page',
	});
	const children = composedPage
		? readComposedPage(primaryRender, composedPage, dependencies.onLayoutChildrenNotRendered)
		: await composeSequentialLayoutChildren(composeContext, primaryRender.html);
	const delivery = getRouteDelivery();
	const inner = [...(delivery?.lateStreams ?? [])];
	const marksChildren = delivery?.streams === true;
	const documentRender = await dependencies.renderComponentWithForeignChildren({
		component: input.htmlTemplate,
		props: input.documentProps,
		children: marksChildren ? `${LAYOUT_CHILDREN_MARKER}${children}` : children,
		integrationContext: { rendererCache },
		documentPart: 'html',
	});

	return {
		documentHtml: marksChildren ? placeInnerRenders(documentRender, inner, () => {}) : documentRender.html,
	};
}

/**
 * Builds the final serialized document HTML for one route page render.
 */
export async function renderPageDocumentShell(
	dependencies: DocumentShellRenderDependencies,
	input: DocumentShellPageRenderInput,
	docType: string,
): Promise<string> {
	const { documentHtml: composedDocumentHtml } = await composeDocumentShell(dependencies, {
		primaryComponent: input.page.component,
		primaryProps: input.page.props,
		foreignChildRoots: input.foreignChildRoots,
		layout: input.layout,
		layouts: input.layouts,
		composedPage: input.composedPage,
		htmlTemplate: input.htmlTemplate,
		documentProps: {
			metadata: input.metadata,
			pageProps: input.pageProps,
			...(input.documentProps ?? {}),
		},
	});

	const documentHtml = input.transformDocumentHtml
		? input.transformDocumentHtml(composedDocumentHtml)
		: composedDocumentHtml;

	return `${docType}${documentHtml}`;
}
