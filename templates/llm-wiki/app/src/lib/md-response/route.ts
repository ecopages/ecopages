import { defineGet } from '@ecopages/core';
import { HttpError } from '@ecopages/core/errors';
import { markdownResponse } from './respond';

/** The Markdown of the entry `slug` names, or `null` when there is none. */
export type GetMarkdown = (slug: string) => Promise<string | null>;

export type MarkdownRouteOptions = {
	/** Path pattern with a slug param, e.g. `/api/wiki/[...slug]`. */
	path: string;
	getMarkdown: GetMarkdown;
};

/**
 * Builds a ready-to-mount route that always returns markdown for `path`.
 *
 * @remarks
 * Static `preview` does not serve API routes: use the page's `.md` twin there.
 *
 * @example
 * ```ts
 * app.add(createMarkdownRoute({ path: "/api/wiki/[...slug]", getMarkdown }))
 * ```
 */
export function createMarkdownRoute(options: MarkdownRouteOptions) {
	return defineGet({
		path: options.path,
		handler: async (ctx) => {
			const slug = [ctx.params.slug ?? []].flat().join('/');
			const body = await options.getMarkdown(slug);
			if (body === null) {
				throw HttpError.NotFound(`Unknown markdown entry: ${slug}`);
			}
			return markdownResponse(body, { method: ctx.request.method });
		},
	});
}
