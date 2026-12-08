import { compile } from '@mdx-js/mdx';
import remarkFrontmatter from 'remark-frontmatter';
import remarkGfm from 'remark-gfm';
import { describe, expect, it } from 'vitest';
import { rehypeHeadingIds } from '../mdx/rehype-heading-ids.ts';
import { codeTabsToMarkdown, type ComponentRules } from './component-rules.ts';
import { extractDoc, type ExtractDocInput } from './extract-doc.ts';

const remarkPlugins = [remarkFrontmatter, remarkGfm];
const entry = { slug: 'guides/install', title: 'Install', description: 'Install the CLI.' };
const codeTabs: ComponentRules = { '@/components/code-tabs': { CodeTabs: codeTabsToMarkdown } };

function extract(source: string, input: Partial<ExtractDocInput> = {}) {
	return extractDoc({ entry, source, remarkPlugins, components: codeTabs, ...input });
}

const page = `---
title: Install
description: Install the CLI.
---

import { CodeTabs } from '@/components/code-tabs';
import { RuiAlert, RuiAlertDescription, RuiAlertTitle } from '@ecopages/radiant-ui/alert';
import * as Ui from '@/components/ui';

# Install

Pick a package manager.

<CodeTabs
	tabs={[
		{ id: 'npm', label: 'npm', code: 'npm install ecopages' },
		{ id: 'config', label: 'eco.config.ts', code: \`export default {};\n\` },
	]}
/>

<RuiAlert variant="info" class="unstyled">
	<RuiAlertTitle>Node version</RuiAlertTitle>
	<RuiAlertDescription>
		<p>Use Node 24 or **later**.</p>
	</RuiAlertDescription>
</RuiAlert>

## Usage

Run it with <Ui.Kbd>{'npx'}</Ui.Kbd> and {someVariable} flags.

| Flag | Meaning |
| --- | --- |
| \`--port\` | The port |
`;

describe('extractDoc', () => {
	it('writes Markdown with no import, no JSX tag and one fenced block per code tab', async () => {
		const { markdown } = await extract(page);

		expect(markdown).not.toMatch(/^import /mu);
		expect(markdown).not.toMatch(/<\/?[A-Z]/u);
		expect(markdown).not.toContain('class="unstyled"');
		expect(markdown).toContain('```shellscript title="npm"\nnpm install ecopages\n```');
		expect(markdown).toContain('```typescript title="eco.config.ts"\nexport default {};\n```');
	});

	it('heads the Markdown with the page title and description, once', async () => {
		const { markdown } = await extract(page);

		expect(markdown.startsWith('# Install\n\n> Install the CLI.\n\nPick a package manager.')).toBe(true);
		expect(markdown.match(/^# /gmu)).toHaveLength(1);
	});

	it('adds the title heading when the page has none', async () => {
		const { markdown } = await extract('Just text.\n', { entry: { slug: 'a/b', title: 'Untitled' } });

		expect(markdown).toBe('# Untitled\n\nJust text.\n');
	});

	it('turns an alert into a blockquote with its title in bold', async () => {
		const { markdown } = await extract(page);

		expect(markdown).toContain('> **Node version**\n>\n> Use Node 24 or **later**.');
	});

	it('keeps the text of unknown components and literal expressions, and drops runtime expressions', async () => {
		const { markdown } = await extract(page);

		expect(markdown).toContain('Run it with npx and  flags.');
		expect(markdown).not.toContain('someVariable');
		expect(markdown).toContain('| `--port` | The port |');
	});

	it('lets a site rule replace a built-in one, matched by import identity rather than local name', async () => {
		const source = `import { RuiAlert as Callout } from '@ecopages/radiant-ui/alert';\n\n<Callout>Hi</Callout>\n`;
		const { markdown } = await extract(source, {
			components: { '@ecopages/radiant-ui/alert': { RuiAlert: () => [{ type: 'thematicBreak' }] } },
		});

		expect(markdown).toBe('# Install\n\n> Install the CLI.\n\n---\n');
	});

	it('falls back to the children when code tabs are not literals', async () => {
		const source = `import { CodeTabs } from '@/components/code-tabs';\n\n<CodeTabs tabs={tabs}>Fallback</CodeTabs>\n`;

		expect((await extract(source)).markdown).toContain('Fallback');
	});
});

describe('extractDoc sections', () => {
	const source = `# Title

Intro text.

## Setup

Setup text.

### Setup

Nested.

#### Deep detail

Deep text.

<Aside>

## Inside JSX

Aside text.

</Aside>

## Explicit {'heading'}
`;

	it('records the intro, then each h2 and h3, with deeper headings and JSX headings as text', async () => {
		const { sections } = await extract(source);

		expect(sections).toEqual([
			{ id: '', depth: 1, heading: 'Install', text: 'Intro text.' },
			{ id: 'setup', depth: 2, heading: 'Setup', text: 'Setup text.' },
			{
				id: 'setup-2',
				depth: 3,
				heading: 'Setup',
				text: 'Nested.\nDeep detail\nDeep text.\nInside JSX\nAside text.',
			},
			{ id: 'explicit', depth: 2, heading: 'Explicit heading', text: '' },
		]);
	});

	it('gives each section the id the compiled page gives its heading', async () => {
		const compiled = String(await compile(source, { remarkPlugins, rehypePlugins: [rehypeHeadingIds], jsx: true }));
		const { sections } = await extract(source);

		for (const { id } of sections.filter((section) => section.id !== '')) {
			expect(compiled).toContain(`id="${id}"`);
		}
		expect(compiled).not.toContain('id="inside-jsx"');
	});
});
