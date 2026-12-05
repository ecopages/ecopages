import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it } from 'vitest';
import { defaultResolveConditions } from './rolldown-adapter-helpers.ts';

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

const roots: string[] = [];
afterEach(() => {
	for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

/** The candidate conditions `runtime`, run with `flags`, enables for an `import`, read from one probe package each. */
function enabledConditions(runtime: 'node' | 'bun', flags: string[]): string[] {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'resolve-conditions-'));
	roots.push(root);
	for (const condition of CANDIDATES) {
		const dir = path.join(root, 'node_modules', `probe-${condition}`);
		fs.mkdirSync(dir, { recursive: true });
		const exports = { [condition]: './yes.js', default: './no.js' };
		fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: `probe-${condition}`, exports }));
		fs.writeFileSync(path.join(dir, 'yes.js'), 'export default true;\n');
		fs.writeFileSync(path.join(dir, 'no.js'), 'export default false;\n');
	}
	const script = [
		`const candidates = ${JSON.stringify(CANDIDATES)};`,
		'const enabled = [];',
		'for (const condition of candidates) if ((await import(`probe-${condition}`)).default) enabled.push(condition);',
		'console.log(JSON.stringify(enabled));',
	].join('\n');
	fs.writeFileSync(path.join(root, 'probe.mjs'), script);
	const command = runtime === 'node' ? process.execPath : 'bun';
	const result = spawnSync(command, [...flags, 'probe.mjs'], { cwd: root, encoding: 'utf8' });
	expect(result.status, result.stderr).toBe(0);
	return JSON.parse(result.stdout.trim()) as string[];
}

describe('defaultResolveConditions', () => {
	it.each([
		['node', []],
		['node', ['--no-addons', '--no-experimental-require-module']],
		['node', ['--conditions=edge-light']],
		['bun', []],
		['bun', ['--no-addons']],
		['bun', ['--conditions=edge-light']],
	] as const)('names the conditions %s enables with %j', (runtime, flags) => {
		expect(new Set(defaultResolveConditions(runtime, flags))).toEqual(
			new Set(enabledConditions(runtime, [...flags])),
		);
	});
});
