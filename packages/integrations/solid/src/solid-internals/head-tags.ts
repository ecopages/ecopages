import { sharedConfig } from 'solid-js/internal';

/** The part of Solid's render context `useHead` calls on the server. */
type HeadContext = { registerHeadTags?: (tags: unknown) => void };

/**
 * A view in which `useHead` fails on the server.
 *
 * @remarks
 * Solid splices these tags into the `<head>` its own render writes, and drops them when it writes none. A Page and an
 * Island render apart from the document, whose `<head>` the Html template owns, so the tags would be missing without
 * a word. It throws where `useHead` is called, so late content fails like any other content that throws.
 */
export function rejectHeadTags(view: () => unknown): () => unknown {
	return () => {
		const context = sharedConfig.context as HeadContext | undefined;
		if (context) {
			context.registerHeadTags = () => {
				throw new Error(
					'[ecopages] A Solid Page, Layout or Island called useHead, but only the Html template renders <head>. Return the title, the description and other page data from the `metadata` of the Page, or call useHead in the Html template (src/includes/html.*).',
				);
			};
		}
		return view();
	};
}
