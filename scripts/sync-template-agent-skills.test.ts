import assert from 'node:assert/strict';
import { test } from 'vitest';
import { rewriteHostedMarkdownLinks } from './sync-template-agent-skills.ts';

test('rewriteHostedMarkdownLinks makes root-relative links absolute', () => {
	const origin = 'https://ecopages.app';
	const markdown = [
		'Read [/llms.txt](/llms.txt).',
		'Also see [more](/llms.txt).',
		'Full rules: [/docs/core/sitemap.md](/docs/core/sitemap.md).',
		'Leave [core](./reference/core.md), [cdn](//example.com/a.js) and https://example.com/llms.txt alone.',
	].join('\n');

	assert.equal(
		rewriteHostedMarkdownLinks(markdown, origin),
		[
			'Read [llms.txt](https://ecopages.app/llms.txt).',
			'Also see [more](https://ecopages.app/llms.txt).',
			'Full rules: [/docs/core/sitemap.md](https://ecopages.app/docs/core/sitemap.md).',
			'Leave [core](./reference/core.md), [cdn](//example.com/a.js) and https://example.com/llms.txt alone.',
		].join('\n'),
	);
});

test('rewriteHostedMarkdownLinks is a no-op when nothing is site-rooted', () => {
	const markdown = 'See [hosted](https://radiant.ecopages.app/skill/SKILL.md).';
	assert.equal(rewriteHostedMarkdownLinks(markdown, 'https://radiant.ecopages.app'), markdown);
});
