import {
	createIntegrationRenderer,
	defineServeIntegration,
	type IntegrationRendererHooks,
	type RenderDelivery,
	type ServeIntegration,
} from '@ecopages/core/integration';

export const STREAMING_INTEGRATION_NAME = 'streaming';

/** What a component of this Integration receives beside its props. */
export type BoundaryContext = {
	boundary: Boundary;
	/** Aborts when the client disconnects or the time limit passes. */
	signal: AbortSignal | undefined;
};

/** Marks a part of the markup whose content may arrive late, and returns the fallback to put in its place. */
export type Boundary = (
	load: (context: BoundaryContext) => string | Promise<string>,
	options?: { fallback?: string },
) => string;

type PendingBoundary = {
	id: string;
	load: Parameters<Boundary>[0];
	fallback: string;
};

type SettledBoundary = {
	boundary: PendingBoundary;
	/** `undefined` when the boundary failed. */
	html: string | undefined;
	/** The boundaries inside `html`, whose fallbacks it holds. */
	nested: PendingBoundary[];
};

/**
 * Swaps a `<template>` into the placeholder two comments mark.
 *
 * @remarks
 * It moves the content and does not clone it, so the shadow roots of server-rendered custom elements stay attached.
 */
const REVEAL_SCRIPT = `window.ecoReveal ??= (id) => {
	const template = document.querySelector('template[data-boundary="' + id + '"]');
	const comments = document.createTreeWalker(document.body, NodeFilter.SHOW_COMMENT);
	let start;
	let end;
	while (!end && comments.nextNode()) {
		if (comments.currentNode.data === id) start = comments.currentNode;
		if (comments.currentNode.data === '/' + id) end = comments.currentNode;
	}
	while (start.nextSibling !== end) start.nextSibling.remove();
	end.before(template.content);
	start.remove();
	end.remove();
	template.remove();
};`;

const placeholder = ({ id, fallback }: PendingBoundary) => `<!--${id}-->${fallback}<!--/${id}-->`;

/** Numbers the boundaries of one render and collects each in the list of the content that holds it. */
function createBoundaries(delivery: RenderDelivery | undefined) {
	let count = 0;
	const collect = (into: PendingBoundary[]): Boundary => {
		return (load, options = {}) => {
			count += 1;
			const pending = { id: `${delivery?.renderId}-${count}`, load, fallback: options.fallback ?? 'Loading' };
			into.push(pending);
			return placeholder(pending);
		};
	};

	const settle = async (boundary: PendingBoundary): Promise<SettledBoundary> => {
		const nested: PendingBoundary[] = [];
		const { signal, onError } = delivery!;
		const aborted = new Promise<never>((_resolve, reject) => {
			if (signal.aborted) reject(signal.reason);
			signal.addEventListener('abort', () => reject(signal.reason), { once: true });
		});
		try {
			const html = await Promise.race([boundary.load({ boundary: collect(nested), signal }), aborted]);
			return { boundary, html, nested };
		} catch (error) {
			onError(error, { retriesInBrowser: false });
			return { boundary, html: undefined, nested: [] };
		}
	};

	return { collect, settle };
}

async function renderShell(
	input: Parameters<NonNullable<IntegrationRendererHooks['renderComponent']>>[0],
	delivery?: RenderDelivery,
) {
	const boundaries: PendingBoundary[] = [];
	const { collect, settle } = createBoundaries(delivery);
	const component = input.component as unknown as (props: Record<string, unknown>) => string | Promise<string>;
	const html = await component({
		...input.props,
		...(input.children === undefined ? {} : { children: input.children }),
		boundary: collect(boundaries),
		signal: delivery?.signal,
	});
	return { html, boundaries, settle };
}

const result = { canAttachAttributes: true, integrationName: STREAMING_INTEGRATION_NAME };

const hooks: IntegrationRendererHooks = {
	renderComponent: async (input) => {
		const { html: shell, boundaries, settle } = await renderShell(input, input.delivery);
		let html = shell;
		const queue = [...boundaries];
		for (let next = queue.shift(); next; next = queue.shift()) {
			const settled = await settle(next);
			if (settled.html === undefined) continue;
			const content = settled.html;
			html = html.replace(placeholder(settled.boundary), () => content);
			queue.push(...settled.nested);
		}
		return { ...result, html };
	},
	streamComponent: async (input, delivery) => {
		const { html, boundaries, settle } = await renderShell(input, delivery);
		const nonce = delivery.nonce ? ` nonce="${delivery.nonce}"` : '';

		async function* frames() {
			const pending = new Map<string, Promise<SettledBoundary>>();
			const start = (next: PendingBoundary[]) => {
				for (const boundary of next) pending.set(boundary.id, settle(boundary));
			};
			start(boundaries);
			while (pending.size > 0) {
				const { boundary, html: content, nested } = await Promise.race(pending.values());
				pending.delete(boundary.id);
				if (content === undefined) continue;
				yield {
					before: `<template data-boundary="${boundary.id}">`,
					html: content,
					after: `</template><script${nonce}>${REVEAL_SCRIPT}ecoReveal(${JSON.stringify(boundary.id)});</script>`,
				};
				start(nested);
			}
		}

		return { ...result, shell: html, frames: frames() };
	},
};

const StreamingRenderer = createIntegrationRenderer(STREAMING_INTEGRATION_NAME, hooks);

/** The serve half of the test Integration: string components with boundaries that stream. */
export function createServeIntegration(): ServeIntegration {
	return defineServeIntegration({
		name: STREAMING_INTEGRATION_NAME,
		extensions: ['.stream.ts'],
		renderer: (base) => new StreamingRenderer(base),
		bundlesPageDependencies: false,
		acceptsParams: false,
		integrationDependencies: [],
	});
}
