import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { declaresIslandComponent, isViewModule } from './view-module.ts';

describe('isViewModule', () => {
	it('does not treat a file of plain components as a view', () => {
		const source = [
			'export type SearchIconProps = { class?: string };',
			'export function SearchIcon(props: SearchIconProps) {',
			'\treturn <svg class={props.class} />;',
			'}',
		].join('\n');

		assert.equal(isViewModule('/app/src/lib/search/search-icon.tsx', source), false);
	});

	it('does not treat a barrel without a default as a view', () => {
		assert.equal(isViewModule('/app/src/components/index.tsx', "export * from './button';"), false);
		assert.equal(isViewModule('/app/src/components/index.tsx', "export { Button } from './button';"), false);
	});

	it('does not count a type exported as default', () => {
		assert.equal(
			isViewModule('/app/src/components/props.tsx', "export type { Props as default } from './types';"),
			false,
		);
	});

	it('treats a default export that is a literal eco.page call as a view, directly or through a top-level const', () => {
		const source = ['export type Props = { title: string };', 'export default eco.page({ render: () => <h1 /> });'];
		assert.equal(isViewModule('/app/src/views/post.tsx', source.join('\n')), true);
		assert.equal(
			isViewModule(
				'/app/src/views/post.tsx',
				'const View = eco.page({ render: () => <h1 /> });\nexport default View;',
			),
			true,
		);
		assert.equal(
			isViewModule(
				'/app/src/views/post.tsx',
				'const View = eco.page({ render: () => <h1 /> });\nexport { View as default };',
			),
			true,
		);
	});

	it('does not treat a default-exported plain component, or another eco declaration, as a view', () => {
		assert.equal(
			isViewModule('/app/src/ui/button.tsx', 'export default function Button() { return <button />; }'),
			false,
		);
		assert.equal(isViewModule('/app/src/ui/button.tsx', 'const View = 1;\nexport { View as default };'), false);
		assert.equal(
			isViewModule('/app/src/ui/card.tsx', 'export default eco.component({ render: () => <div /> });'),
			false,
		);
		assert.equal(
			isViewModule(
				'/app/src/ui/page.tsx',
				'const page = eco.page;\nexport default page({ render: () => <h1 /> });',
			),
			false,
		);
	});

	it('does not follow a re-exported default: the view file holds the literal eco.page call, as a route file does', () => {
		assert.equal(isViewModule('/app/src/views/post.tsx', "export { default } from './post-view';"), false);
		assert.equal(isViewModule('/app/src/ui/index.ts', "export { default as Button } from './button';"), false);
	});

	it('does not treat a script module that does not parse as a view, so its loader reports the error', () => {
		assert.equal(
			isViewModule('/app/src/views/post.tsx', 'export default eco.page({ render: () => <h1> });'),
			false,
		);
	});

	it('reads the call whatever trivia separates its parts, and not a computed member', () => {
		assert.equal(isViewModule('/app/src/views/post.tsx', 'export default eco /* page */ .page({});'), true);
		assert.equal(
			isViewModule('/app/src/views/post.tsx', "// eco.page\nconst page = 'page';\nexport default eco[page]({});"),
			false,
		);
	});

	it('treats files that are not script modules as views', () => {
		assert.equal(isViewModule('/app/src/views/post.html', '<h1>Post</h1>'), true);
		assert.equal(isViewModule('/app/src/views/post.mdx', 'export const meta = {};\n\n# Post'), true);
	});
});

describe('declaresIslandComponent', () => {
	it('detects exported eco.component calls that set island to true or a trigger object', () => {
		assert.equal(
			declaresIslandComponent(
				'/app/src/components/counter.tsx',
				'export const Counter = eco.component({ island: true, render: () => <button /> });',
			),
			true,
		);
		assert.equal(
			declaresIslandComponent(
				'/app/src/components/counter.tsx',
				"export default eco.component({ island: { 'on:visible': true }, render: () => <button /> });",
			),
			true,
		);
		assert.equal(
			declaresIslandComponent(
				'/app/src/components/counter.tsx',
				"const Counter = eco.component({ island: { 'on:idle': true }, render: () => <button /> });\nexport { Counter };",
			),
			true,
		);
		assert.equal(
			declaresIslandComponent(
				'/app/src/components/counter.tsx',
				"export const Counter = eco.component({ island: { 'on:interaction': 'click' }, render: () => <button /> } as const);",
			),
			true,
		);
		assert.equal(
			declaresIslandComponent(
				'/app/src/components/counter.tsx',
				'export const Counter = eco.component({ ...islandOptions, render: () => <button /> });',
			),
			true,
		);
		assert.equal(
			declaresIslandComponent(
				'/app/src/components/counter.tsx',
				'export const Counter = eco.component(islandOptions);',
			),
			true,
		);
	});

	it('rejects non-island components, disabled island values, pages, re-exports, and non-script files', () => {
		assert.equal(
			declaresIslandComponent(
				'/app/src/components/card.tsx',
				'export const Card = eco.component({ ...islandOptions, island: false, render: () => <div /> });',
			),
			false,
		);
		assert.equal(
			declaresIslandComponent(
				'/app/src/components/card.tsx',
				'export const Card = eco.component({ render: () => <div /> });',
			),
			false,
		);
		assert.equal(
			declaresIslandComponent(
				'/app/src/components/card.tsx',
				'export const Card = eco.component({ island: false, render: () => <div /> });',
			),
			false,
		);
		assert.equal(
			declaresIslandComponent(
				'/app/src/components/card.tsx',
				'export const Card = eco.component({ island: undefined, render: () => <div /> });',
			),
			false,
		);
		assert.equal(
			declaresIslandComponent('/app/src/views/page.tsx', 'export default eco.page({ render: () => <main /> });'),
			false,
		);
		assert.equal(
			declaresIslandComponent('/app/src/components/index.tsx', "export { Counter } from './counter';"),
			false,
		);
		assert.equal(
			declaresIslandComponent('/app/src/views/post.html', '<p>eco.component({ island: true })</p>'),
			false,
		);
		assert.equal(
			declaresIslandComponent(
				'/app/src/components/broken.tsx',
				'export const Counter = eco.component({ island: true, render: () => <button });',
			),
			false,
		);
	});
});
