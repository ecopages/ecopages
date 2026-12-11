import { afterEach, describe, expect, it } from 'vitest';
import { docsTocHeadingSelector } from './docs-layout.tsx';

function headingsFound(selector: string): string[] {
	return [...document.querySelectorAll(selector)].map((heading) => heading.textContent ?? '');
}

describe('docsTocHeadingSelector', () => {
	afterEach(() => {
		document.body.innerHTML = '';
	});

	it('finds h2 and h3 but none inside or on a [data-toc-exclude] element by default', () => {
		document.body.innerHTML = `
			<h2>Install</h2>
			<h3>With pnpm</h3>
			<h4>Deep</h4>
			<div data-toc-exclude><form><h2>Demo form</h2></form></div>
			<h3 data-toc-exclude>Hidden</h3>
		`;

		expect(headingsFound(docsTocHeadingSelector())).toEqual(['Install', 'With pnpm']);
	});

	it('finds the headings the options name, less the ones the exclude selector matches', () => {
		document.body.innerHTML = `
			<h2>Install</h2>
			<h4>Deep</h4>
			<section class="demo"><h2>Demo</h2></section>
		`;

		expect(headingsFound(docsTocHeadingSelector({ headings: 'h2,h4', exclude: '.demo' }))).toEqual([
			'Install',
			'Deep',
		]);
	});
});
