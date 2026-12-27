import { eco, toAbsoluteUrl, toPagePath } from '@ecopages/core';
import { entries } from 'ecopages:content/posts';

function escapeXml(value: string): string {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&apos;');
}

export default eco.file({
	content: () => {
		const items = entries
			.map((entry) => {
				const link = toAbsoluteUrl(toPagePath(`/posts/${encodeURIComponent(entry.slug)}`));
				const pubDate = new Date(`${entry.date}T00:00:00Z`).toUTCString();
				return `    <item>
		<title>${escapeXml(entry.title)}</title>
		<link>${escapeXml(link)}</link>
		<description>${escapeXml(entry.description)}</description>
		<pubDate>${pubDate}</pubDate>
	</item>`;
			})
			.join('\n\n');
		return `<?xml version="1.0" encoding="UTF-8" ?>
<rss version="2.0">
  <channel>
    <title>EcoBlog</title>
    <link>${escapeXml(toAbsoluteUrl('/'))}</link>
    <description>A content-driven Ecopages Solid blog.</description>

${items}
  </channel>
</rss>
`;
	},
});
