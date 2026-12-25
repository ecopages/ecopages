import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const repoRoot = path.resolve(import.meta.dirname, '..');
const fixturesDir = path.join(repoRoot, 'e2e/fixtures');
const tsc = path.join(repoRoot, 'node_modules/typescript/bin/tsc');

/** How many `tsc` processes run at once: each takes a few hundred MB. */
const CONCURRENCY = 3;

/**
 * What a fixture needs beside its own `tsconfig.json`, which stays the one an app has.
 *
 * @remarks
 * `types` names the declarations every types entry references, so no fixture has to run `ecopages types` first.
 * `runExternalCode` lets the content mapper of the `css-modules` fixture run.
 */
const TSC_OPTIONS = [
	'--noEmit',
	'--allowImportingTsExtensions',
	'--runExternalCode',
	'--types',
	'node,@ecopages/core/declarations,@ecopages/core/env',
];

/**
 * The fixtures with a `src` folder that neither have a `tsconfig.json` nor are included in `e2e/tsconfig.json`, so
 * nothing would type-check them.
 */
function findUncheckedFixtures(): string[] {
	const e2eConfig = readFileSync(path.join(repoRoot, 'e2e/tsconfig.json'), 'utf8');
	return readdirSync(fixturesDir).filter(
		(name) =>
			existsSync(path.join(fixturesDir, name, 'src')) &&
			!existsSync(path.join(fixturesDir, name, 'tsconfig.json')) &&
			!e2eConfig.includes(`"fixtures/${name}/**/*"`),
	);
}

/** Checks one fixture with its own `tsconfig.json`; resolves with what `tsc` printed when it fails. */
function checkFixture(fixture: string): Promise<string | undefined> {
	const pretty = process.stdout.isTTY ? 'true' : 'false';
	return new Promise((resolve, reject) => {
		const child = spawn(process.execPath, [tsc, '-p', '.', '--pretty', pretty, ...TSC_OPTIONS], {
			cwd: path.join(fixturesDir, fixture),
			stdio: ['ignore', 'pipe', 'inherit'],
		});
		let output = '';
		child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
			output += chunk;
		});
		child.on('error', reject);
		child.on('close', (code) => resolve(code === 0 ? undefined : output || `tsc exited with ${code}`));
	});
}

/**
 * Type-checks the app code of every e2e fixture that has a `tsconfig.json`, or of the fixtures named as arguments.
 *
 * @remarks
 * Each fixture is its own program, because the fixtures differ in the JSX runtime and in where `@/*` points. Those
 * without a `tsconfig.json` are included in the program of `e2e/tsconfig.json`.
 */
async function main(): Promise<void> {
	const unchecked = findUncheckedFixtures();
	if (unchecked.length > 0) {
		console.error(
			`Give these e2e fixtures a tsconfig.json or include them in e2e/tsconfig.json: ${unchecked.join(', ')}`,
		);
		process.exit(1);
	}

	const wanted = process.argv.slice(2);
	const checkable = readdirSync(fixturesDir).filter((name) =>
		existsSync(path.join(fixturesDir, name, 'tsconfig.json')),
	);
	const unknown = wanted.filter((name) => !checkable.includes(name));
	if (unknown.length > 0) {
		console.error(`No e2e fixture with a tsconfig.json: ${unknown.join(', ')}`);
		process.exit(1);
	}
	const fixtures = wanted.length > 0 ? wanted : checkable;
	if (fixtures.length === 0) {
		console.error(`No fixture with a tsconfig.json in ${fixturesDir}`);
		process.exit(1);
	}
	const failed: string[] = [];
	const queue = [...fixtures];

	async function work(): Promise<void> {
		for (let fixture = queue.shift(); fixture !== undefined; fixture = queue.shift()) {
			const errors = await checkFixture(fixture);
			if (errors === undefined) continue;
			failed.push(fixture);
			console.error(`== e2e/fixtures/${fixture}\n${errors}`);
		}
	}
	await Promise.all(Array.from({ length: CONCURRENCY }, work));

	if (failed.length > 0) {
		console.error(`Type errors in ${failed.length} of ${fixtures.length} fixtures: ${failed.sort().join(', ')}`);
		process.exit(1);
	}
	console.log(`Type-checked ${fixtures.length} fixtures.`);
}

await main();
