import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import type { EcoComponentScriptEntry } from '../../types/contracts.ts';
import { declareAssetEntries, type InlineScriptCheck } from './declared-asset-collection.ts';
import { declareLazyScriptEntries } from './lazy-entry-collection.ts';
import { assertClassicInlineScript } from './inline-script-check.ts';
import { SourceKeys } from '../../utils/source-key.ts';

const errors = { invalidStylesheetEntry: 'invalid stylesheet', invalidScriptEntry: 'invalid script' };

/** Declares as the build and dev do, with the build runtime's inline script check, or, given `null`, as a sealed start does. */
function declare(
	scriptEntries: Array<string | EcoComponentScriptEntry>,
	check: InlineScriptCheck | null = assertClassicInlineScript,
) {
	return declareAssetEntries({
		stylesheetEntries: [],
		scriptEntries,
		componentDir: 'src/includes',
		componentFile: 'src/includes/html.tsx',
		keys: new SourceKeys('/app'),
		errors,
		checkInlineScript: check ?? undefined,
	});
}

describe('declareAssetEntries inline scripts', () => {
	it('declares an authored script as an inline classic head script', () => {
		const [declared] = declare([{ content: "document.documentElement.dataset.theme = 'dark';" }]);

		expect(declared).toMatchObject({
			kind: 'script',
			asset: {
				kind: 'script',
				source: 'content',
				content: "document.documentElement.dataset.theme = 'dark';",
				inline: true,
				bundle: false,
				position: 'head',
			},
		});
		expect(declared?.asset).not.toHaveProperty('attributes.type');
	});

	it('keeps the declared attributes', () => {
		const [declared] = declare([
			{ content: 'run()', attributes: { id: 'theme-init', 'data-eco-persist': 'true' } },
		]);

		expect(declared?.asset).toMatchObject({ attributes: { id: 'theme-init', 'data-eco-persist': 'true' } });
	});

	it.each([
		['a static import', "import x from 'y';"],
		['a side-effect import', "import 'y';"],
		['an export', 'export const a = 1;'],
		['a dynamic import', "import('y');"],
		['import.meta', 'console.log(import.meta.url);'],
		['a top-level await', 'await Promise.resolve();'],
		['a syntax error', 'const = ;'],
	])('rejects %s and names the component', (_label, content) => {
		expect(() => declare([{ content }])).toThrow(/src\/includes\/html\.tsx.*classic script.*\.script\.ts/s);
	});

	it('checks an inline script only through the check it is given, so a sealed start parses none', () => {
		const check = vi.fn();

		declare([{ content: 'run()' }], check);

		expect(check).toHaveBeenCalledExactlyOnceWith('src/includes/html.tsx', 'run()');
		expect(declare([{ content: "import x from 'y';" }], null)).toHaveLength(1);
	});

	it('accepts the words import and export in a comment, a string and an identifier', () => {
		const content = [
			"// import x from 'y'",
			"const s = 'export const a = 1';",
			'const importer = { export: 1, await: 2 };',
			'/* import("y") */',
		].join('\n');

		expect(() => declare([{ content }])).not.toThrow();
	});

	it('rejects a type attribute, since the script is always classic', () => {
		expect(() => declare([{ content: 'run()', attributes: { type: 'module' } }])).toThrow(
			/src\/includes\/html\.tsx.*type/s,
		);
	});

	it('rejects an entry that sets both src and content', () => {
		const entry = { src: './a.script.ts', content: 'run()' } as unknown as EcoComponentScriptEntry;

		expect(() => declare([entry])).toThrow(/src\/includes\/html\.tsx.*both/s);
	});

	it('rejects an entry with neither src nor content', () => {
		expect(() => declare([{} as unknown as EcoComponentScriptEntry])).toThrow('invalid script');
	});
});

describe('declareLazyScriptEntries', () => {
	it('rejects a lazy entry that carries content', () => {
		const entry = {
			lazy: { 'on:idle': true },
			content: 'console.log(1)',
		} as unknown as EcoComponentScriptEntry;

		expect(() =>
			declareLazyScriptEntries({
				scriptEntries: [entry],
				keys: new SourceKeys('/app'),
				componentDir: 'src/components',
				componentFile: 'src/components/menu.ts',
				resolveLazyScripts: () => '',
				lazyScriptMissingSrcMessage: 'a lazy script needs src',
			}),
		).toThrow('a lazy script needs src');
	});

	it('hashes the entry of a lazy script in a linked package the same from a root at any depth', () => {
		const workspace = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-lazy-package-'))));
		onTestFinished(() => rmSync(workspace, { recursive: true, force: true }));
		mkdirSync(path.join(workspace, 'packages', 'ui', 'src'), { recursive: true });
		writeFileSync(path.join(workspace, 'packages', 'ui', 'package.json'), JSON.stringify({ name: '@acme/ui' }));
		const entryHashFrom = (rootDir: string) =>
			declareLazyScriptEntries({
				scriptEntries: [{ src: './menu.script.ts', lazy: { 'on:idle': true } }],
				keys: new SourceKeys(rootDir),
				componentDir: 'package:@acme/ui/src',
				componentFile: 'package:@acme/ui/src/menu.ts',
				resolveLazyScripts: () => '',
				lazyScriptMissingSrcMessage: 'a lazy script needs src',
			})[0]?.entryHash;

		expect(entryHashFrom(path.join(workspace, 'apps', 'site'))).toBe(
			entryHashFrom(path.join(workspace, 'a', 'b', 'site')),
		);
	});
});

describe('declareAssetEntries stylesheets', () => {
	it.each(['../styles/theme.css', '../../.env', '../../server.key'])(
		'refuses %s, which leads to a denied file, by the path as written',
		(src) => {
			const root = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-declared-style-'))));
			onTestFinished(() => rmSync(root, { recursive: true, force: true }));
			mkdirSync(path.join(root, 'src/includes'), { recursive: true });
			mkdirSync(path.join(root, 'src/styles'), { recursive: true });
			writeFileSync(path.join(root, '.env'), 'SECRET=1');
			writeFileSync(path.join(root, 'server.key'), 'key');
			symlinkSync('../../.env', path.join(root, 'src/styles/theme.css'));

			expect(() =>
				declareAssetEntries({
					stylesheetEntries: [src],
					scriptEntries: [],
					componentDir: 'src/includes',
					componentFile: 'src/includes/html.tsx',
					keys: new SourceKeys(root),
					errors,
				}),
			).toThrow('can hold secrets');
		},
	);
});
