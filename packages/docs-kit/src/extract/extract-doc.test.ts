import { compile } from '@mdx-js/mdx';
import { parseMdxAst } from '@ecopages/mdx/core/ast';
import type { Root } from 'mdast';
import { toString } from 'mdast-util-to-string';
import remarkFrontmatter from 'remark-frontmatter';
import remarkGfm from 'remark-gfm';
import { describe, expect, it } from 'vitest';
import { rehypeHeadingAnchors } from '../mdx/rehype-heading-anchors.ts';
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

	it('keeps the file title of a fenced block, as the page shows it', async () => {
		const { markdown } = await extract('```ts title="eco.config.ts"\nexport default {};\n```\n');

		expect(markdown).toContain('```ts title="eco.config.ts"\nexport default {};\n```');
	});

	it('heads the Markdown with the page title and description, once', async () => {
		const { markdown } = await extract(page);

		expect(markdown).toMatch(/^# Install\n\n> Install the CLI\.\n\nPick a package manager\./u);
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

describe('extractDoc with inline JSX', () => {
	const untitled = { entry: { slug: 't', title: 'T' } };

	it('keeps inline JSX inside its paragraph, and the paragraph apart from the next block', async () => {
		const { markdown, sections } = await extract(
			'Hello <strong>there</strong>. Use <Badge>new</Badge>, ok.\n\nNext paragraph.\n',
			untitled,
		);

		expect(markdown).toBe('# T\n\nHello there. Use new, ok.\n\nNext paragraph.\n');
		expect(sections).toEqual([
			{ id: '', depth: 1, heading: 'T', text: 'Hello there. Use new, ok.\nNext paragraph.' },
		]);
	});

	it('keeps a one-line JSX block a paragraph of its own, with its inline JSX inside', async () => {
		const { markdown, sections } = await extract(
			'Hello <strong>there</strong>. Use <Badge>new</Badge>, ok.\n\n<Callout>Hi <code>x</code>.</Callout>\n',
			untitled,
		);

		expect(markdown).toBe('# T\n\nHello there. Use new, ok.\n\nHi `x`.\n');
		expect(sections).toEqual([{ id: '', depth: 1, heading: 'T', text: 'Hello there. Use new, ok.\nHi x.' }]);
	});

	it('still writes code tabs inside a JSX block as fenced blocks between paragraphs', async () => {
		const source = `import { CodeTabs } from '@/components/code-tabs';

<Aside>

Before <em>tabs</em>.

<CodeTabs tabs={[{ label: 'npm', code: 'npm i' }]} />

<Note>After.</Note>

</Aside>
`;
		const { markdown, sections } = await extract(source, untitled);

		expect(markdown).toBe('# T\n\nBefore tabs.\n\n```shellscript title="npm"\nnpm i\n```\n\nAfter.\n');
		expect(sections[0]?.text).toBe('Before tabs.\nnpm i\nAfter.');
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

## Expression {'heading'}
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
			{ id: 'expression', depth: 2, heading: 'Expression heading', text: '' },
		]);
	});

	it('gives the sections the ids of the compiled page, in order', async () => {
		const compiled = String(await compile(source, { remarkPlugins, rehypePlugins: [rehypeHeadingIds], jsx: true }));
		const { sections } = await extract(source);

		expect(sections.filter((section) => section.id !== '').map((section) => section.id)).toEqual(
			[...compiled.matchAll(/<_components\.h[23] id="([^"]+)"/gu)].map((match) => match[1]),
		);
		expect(compiled).not.toContain('id="inside-jsx"');
	});

	it('is unaffected by heading anchors: same ids as the anchored page, and no anchor text', async () => {
		const compiled = String(
			await compile(source, {
				remarkPlugins,
				rehypePlugins: [rehypeHeadingIds, rehypeHeadingAnchors],
				jsx: true,
			}),
		);
		const { sections, markdown } = await extract(source);

		expect(compiled).toContain('docs-heading-anchor');
		expect(sections.filter((section) => section.id !== '').map((section) => section.id)).toEqual(
			[...compiled.matchAll(/<_components\.h[23] id="([^"]+)"/gu)].map((match) => match[1]),
		);
		expect(JSON.stringify(sections)).not.toContain('Link to section');
		expect(markdown).not.toContain('Link to section');
	});

	it('keeps an explicit id, and numbers a later duplicate after it', async () => {
		const presetId = () => (tree: Root) => {
			const heading = tree.children.find((node) => node.type === 'heading');
			if (heading) heading.data = { hProperties: { id: 'setup' } };
		};
		const { sections } = await extract('## Install\n\nA.\n\n## Setup\n\nB.\n', {
			remarkPlugins: [...remarkPlugins, presetId],
		});

		expect(sections.map((section) => section.id)).toEqual(['setup', 'setup-2']);
	});

	it("pairs headings a plugin splices in from another file, which keep that file's positions", async () => {
		const included = await parseMdxAst('## Included\n\nIncluded text.\n');
		const include = () => (tree: Root) => {
			tree.children = tree.children.flatMap((node) =>
				node.type === 'paragraph' && toString(node) === 'INCLUDE' ? included.children : [node],
			);
		};
		const { sections } = await extract('## Host\n\nHost text.\n\nINCLUDE\n', {
			remarkPlugins: [...remarkPlugins, include],
		});

		expect(sections.map(({ id, heading }) => ({ id, heading }))).toEqual([
			{ id: 'host', heading: 'Host' },
			{ id: 'included', heading: 'Included' },
		]);
	});
	it('parses the frontmatter when the remark plugins leave it out', async () => {
		const doc = await extractDoc({ entry, source: page, components: codeTabs });

		expect(doc.markdown).not.toContain('title: Install');
		expect(doc.sections.map((section) => section.id)).not.toContainEqual(expect.stringContaining('title'));
	});
});
