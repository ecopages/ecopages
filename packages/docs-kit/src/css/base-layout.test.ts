import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { describe, expect, it } from 'vitest';

const stylesheet = fileSystem.readFileSync(
	path.join(path.dirname(path.fromFileUrl(import.meta.url)), 'base-layout.css'),
);

/** The declarations of the first rule whose selector is exactly `selector`, nested blocks included. */
function ruleBody(selector: string): string {
	const start = stylesheet.indexOf(`${selector} {`);
	if (start === -1) throw new Error(`base-layout.css has no ${selector} rule.`);
	let depth = 0;
	for (let index = stylesheet.indexOf('{', start); index < stylesheet.length; index++) {
		if (stylesheet[index] === '{') depth++;
		if (stylesheet[index] === '}' && --depth === 0) return stylesheet.slice(start, index + 1);
	}
	throw new Error(`base-layout.css leaves ${selector} open.`);
}

describe('base-layout.css', () => {
	it("leaves the base layout's main without padding, so the page sets its own spacing", () => {
		const main = ruleBody('.docs-base-layout__main');

		expect(main).toContain('max-width: var(--docs-container, 90rem)');
		expect(main).not.toMatch(/padding/u);
	});
});
