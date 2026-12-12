/** A link the not-found twin lists, with its absolute URL. */
export type NotFoundLink = { title: string; url: string; note?: string };

/**
 * Renders `/404.md`: what happened, then the links an agent can recover from, each absolute.
 *
 * @remarks
 * It says nothing about the path that was asked for, since a static host serves the same file for every missing
 * path.
 */
export function renderNotFoundMarkdown(siteTitle: string, links: readonly NotFoundLink[]): string {
	const lines = [
		'# Page not found',
		'',
		`This page does not exist on ${siteTitle}. It may have moved or been deleted.`,
		'',
		'## Where to go next',
		'',
		...links.map((link) => `- [${link.title}](${link.url})${link.note ? `: ${link.note}` : ''}`),
	];
	return `${lines.join('\n')}\n`;
}
