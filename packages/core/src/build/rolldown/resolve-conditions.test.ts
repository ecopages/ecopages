import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it } from 'vitest';
import { defaultResolveConditions, parseNodeOptions } from './resolve-conditions.ts';

const CANDIDATES = [
	'bun',
	'node',
	'node-addons',
	'module-sync',
	'deno',
	'browser',
	'worker',
	'module',
	'development',
	'production',
	'edge-light',
];

const helpersUrl = import.meta.resolve('./resolve-conditions.ts');

const roots: string[] = [];
afterEach(() => {
	for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

type Probe = { imported: string[]; required: string[]; runtimeResolveConditions: string[] };

/**
 * The candidate conditions `runtime`, launched with `flags` and `env`, enables for an `import` and for a `require()`,
 * read from one probe package each, and what {@link runtimeResolveConditions} answers in that process.
 */
function probe(runtime: 'node' | 'bun', flags: string[], env: Record<string, string> = {}): Probe {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'resolve-conditions-'));
	roots.push(root);
	for (const condition of CANDIDATES) {
		const dir = path.join(root, 'node_modules', `probe-${condition}`);
		fs.mkdirSync(dir, { recursive: true });
		const exports = { [condition]: './yes.cjs', default: './no.cjs' };
		fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: `probe-${condition}`, exports }));
		fs.writeFileSync(path.join(dir, 'yes.cjs'), 'module.exports = true;\n');
		fs.writeFileSync(path.join(dir, 'no.cjs'), 'module.exports = false;\n');
	}
	const script = [
		"import { createRequire } from 'node:module';",
		`const { runtimeResolveConditions } = await import(${JSON.stringify(helpersUrl)});`,
		'const require = createRequire(import.meta.url);',
		`const candidates = ${JSON.stringify(CANDIDATES)};`,
		'const imported = [];',
		'const required = [];',
		'for (const condition of candidates) {',
		'\tif ((await import(`probe-${condition}`)).default) imported.push(condition);',
		'\tif (require(`probe-${condition}`)) required.push(condition);',
		'}',
		'console.log(JSON.stringify({ imported, required, runtimeResolveConditions: runtimeResolveConditions() }));',
	].join('\n');
	fs.writeFileSync(path.join(root, 'probe.mjs'), script);
	const result = spawnSync(runtime === 'node' ? process.execPath : 'bun', [...flags, 'probe.mjs'], {
		cwd: root,
		encoding: 'utf8',
		env: { ...process.env, NODE_OPTIONS: '', BUN_OPTIONS: '', ...env },
	});
	expect(result.status, result.stderr).toBe(0);
	return JSON.parse(result.stdout.trim().split('\n').at(-1)!) as Probe;
}

describe('defaultResolveConditions', () => {
	it.each([
		['node', []],
		['node', ['--no-addons', '--no-experimental-require-module']],
		['node', ['--conditions=edge-light']],
		['node', ['--no-addons', '--addons']],
		['node', ['--no-require-module']],
		['node', ['--no-require-module', '--experimental-require-module']],
		['bun', []],
		['bun', ['--no-addons']],
		['bun', ['--conditions=edge-light']],
	] as const)('names the conditions %s enables with %j, for an import and a require()', (runtime, flags) => {
		const enabled = probe(runtime, [...flags]);

		expect(new Set(defaultResolveConditions(runtime, flags))).toEqual(new Set(enabled.imported));
		expect(new Set(defaultResolveConditions(runtime, flags))).toEqual(new Set(enabled.required));
	});
});

describe('runtimeResolveConditions', () => {
	it.each([
		['node', [], { NODE_OPTIONS: '--conditions "edge-light" --no_addons' }],
		['node', ['--addons'], { NODE_OPTIONS: '--no-addons' }],
		[
			'node',
			['--conditions', 'worker'],
			{ NODE_OPTIONS: '"--conditions=edge-light" --no-experimental-require-module' },
		],
		['node', ['--no-require-module'], {}],
		['node', ['--require-module'], { NODE_OPTIONS: '--no-experimental-require-module' }],
		['node', [], { NODE_OPTIONS: '--no_require_module' }],
		['bun', ['--no-addons'], { NODE_OPTIONS: '--conditions=worker' }],
		['bun', [], { BUN_OPTIONS: '--conditions=edge-light --no-addons' }],
	] as const)('names the conditions %s enables when launched with %j and %j', (runtime, flags, env) => {
		const enabled = probe(runtime, [...flags], env);

		expect(new Set(enabled.runtimeResolveConditions)).toEqual(new Set(enabled.imported));
	});
});

describe('parseNodeOptions', () => {
	it.each([
		['--no-addons  --conditions=a', ['--no-addons', '--conditions=a']],
		['--conditions "a b"', ['--conditions', 'a b']],
		['"--conditions=a b" -C c', ['--conditions=a b', '-C', 'c']],
		['--conditions "say \\"hi\\""', ['--conditions', 'say "hi"']],
		['--conditions=a\\b', ['--conditions=a\\b']],
		['', []],
	])('splits %j as Node does', (value, expected) => {
		expect(parseNodeOptions(value)).toEqual(expected);
	});
});
