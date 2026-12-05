import { describe, expect, it } from 'vitest';
import { GRAPH_VERSION_TOKEN, stampVendorOutput } from './dev-transform-vendor-stamp.ts';

const files = new Set(['chunk-a.js', 'lazy-b.js', 'other.js']);

describe('stampVendorOutput', () => {
	it('names the version on a static import, a re-export and a literal dynamic import of a sibling file', () => {
		const source = [
			'import { a } from "./chunk-a.js";',
			"export { b } from './lazy-b.js';",
			'export * from "./other.js";',
			'export const lazy = () => import("./lazy-b.js");',
		].join('\n');

		expect(stampVendorOutput(source, 'p.2', files)).toBe(
			[
				'import { a } from "./chunk-a.js?g=p.2";',
				"export { b } from './lazy-b.js?g=p.2';",
				'export * from "./other.js?g=p.2";',
				'export const lazy = () => import("./lazy-b.js?g=p.2");',
			].join('\n'),
		);
	});

	it.each(['chunk+a.js', 'chunk~b.js', 'chunk$c.js', 'chunk@d.js', 'chunk e.js'])(
		'names the version on an import of the sibling file %s, whatever characters its name holds',
		(name) => {
			const source = `import { a } from "./${name}";`;

			expect(stampVendorOutput(source, 'p.2', new Set([name]))).toBe(`import { a } from "./${name}?g=p.2";`);
		},
	);

	it('leaves a string that is not an import as it is, even when it names a sibling file', () => {
		const source = [
			'import { a } from "./chunk-a.js";',
			'export const worker = "./lazy-b.js";',
			"export const path = './other.js';",
			'export const comment = `import "./other.js"`;',
		].join('\n');

		const stamped = stampVendorOutput(source, 'p.2', files);

		expect(stamped).toContain('from "./chunk-a.js?g=p.2"');
		expect(stamped).toContain('worker = "./lazy-b.js";');
		expect(stamped).toContain("path = './other.js';");
		expect(stamped).toContain('`import "./other.js"`');
	});

	it('leaves a relative import of a file that is not an output of the build', () => {
		expect(stampVendorOutput('import "./missing.js";', 'p.2', files)).toBe('import "./missing.js";');
	});

	it('replaces the token of a browser-first entry import with the version', () => {
		const source = `import { core } from "/assets/vendors/core.1.js?g=${GRAPH_VERSION_TOKEN}";\nexport const data = "${GRAPH_VERSION_TOKEN}";`;

		expect(stampVendorOutput(source, 'p.2', files)).toBe(
			`import { core } from "/assets/vendors/core.1.js?g=p.2";\nexport const data = "${GRAPH_VERSION_TOKEN}";`,
		);
	});

	it('returns a source with nothing to name as it is', () => {
		const source = 'export const answer = 42;';

		expect(stampVendorOutput(source, 'p.2', files)).toBe(source);
	});
});
