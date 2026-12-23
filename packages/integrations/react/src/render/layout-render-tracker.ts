import type { EcoComponent } from '@ecopages/core';
import { LayoutChildrenNotRenderedError } from '@ecopages/core/integration';
import type { Context, FunctionComponent, ReactNode } from 'react';
import type { ReactRuntimeModules } from './react-runtime.ts';

type React = ReactRuntimeModules['react'];

/** The innermost tier one React render reached: a Layout by its index, {@link PAGE_TIER}, or -1 for none. */
type RenderReach = { tier: number };

const PAGE_TIER = Number.MAX_SAFE_INTEGER;

const TIER_MARK = /<!--eco-react-tier:(\d+)-->/g;

/**
 * Finds the Layout of a composed Page whose children are not in the markup.
 *
 * @remarks
 * What React's own render reaches is in the markup, or React reported why not. The children of a Foreign Component
 * are rendered before that component and may be left out, so the HTML of each such render starts with a comment that
 * names the innermost tier in it, and only the comments that arrive count. A comment React would write needs an
 * element around the Page, which loses rows in a `<table>` and joins text nodes hydration expects apart. A Foreign
 * Component that escapes its children, as in `srcdoc` or in JSON with `\u003c`, hides the comment and is reported as
 * dropping them.
 *
 * A tier is wrapped in a function that records it and then calls the tier directly, so the tree keeps its depth and
 * `useId` values match the browser's. Use it for server renders only.
 */
export class LayoutRenderTracker {
	private readonly react: React;
	private readonly layouts = new Map<number, EcoComponent>();
	private readonly page: EcoComponent;
	private readonly inMarkup: RenderReach = { tier: -1 };
	private readonly currentRender: Context<RenderReach>;

	constructor(react: React, page: EcoComponent) {
		this.react = react;
		this.page = page;
		this.currentRender = react.createContext(this.inMarkup);
	}

	trackLayout(
		Layout: FunctionComponent<Record<string, unknown>>,
		index: number,
	): FunctionComponent<Record<string, unknown>> {
		this.layouts.set(index, Layout as EcoComponent);
		return this.track(Layout, index);
	}

	trackPage<P extends Record<string, unknown>>(Page: FunctionComponent<P>): FunctionComponent<P> {
		return this.track(Page, PAGE_TIER);
	}

	private track<P extends Record<string, unknown>>(Tier: FunctionComponent<P>, tier: number): FunctionComponent<P> {
		return (props) => {
			const render = this.react.useContext(this.currentRender);
			render.tier = Math.max(render.tier, tier);
			return Tier(props);
		};
	}

	/** Prepares the children of a Foreign Component for a render of their own, whose HTML goes through `mark`. */
	trackForeignChildren(children: ReactNode): { element: ReactNode; mark: (html: string) => string } {
		const render: RenderReach = { tier: -1 };
		return {
			element: this.react.createElement(this.currentRender.Provider, { value: render }, children),
			mark: (html) => (render.tier < 0 ? html : `<!--eco-react-tier:${render.tier}-->${html}`),
		};
	}

	/** Records the tiers in resolved markup and returns it without the comments. */
	readMarkup(html: string): string {
		return html.replace(TIER_MARK, (_mark, tier) => {
			this.inMarkup.tier = Math.max(this.inMarkup.tier, Number(tier));
			return '';
		});
	}

	/** Returns the error for the innermost Layout in the markup when the Page is not in it. */
	findLayoutWithoutChildren(): LayoutChildrenNotRenderedError | undefined {
		const layout = this.layouts.get(this.inMarkup.tier);
		return layout && LayoutChildrenNotRenderedError.forLayout(layout, this.page);
	}
}
