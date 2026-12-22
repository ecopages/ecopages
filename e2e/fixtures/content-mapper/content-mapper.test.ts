import { spawnSync } from 'node:child_process';
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));

/** The packages the app installs. */
const INSTALLED = {
	'@ecopages/core': 'packages/core',
	'@ecopages/lightningcss-processor': 'packages/processors/lightningcss-processor',
};

const CONFIG = `import { lightningCssProcessorPlugin } from '@ecopages/lightningcss-processor';
import { suffixNesting } from '@ecopages/lightningcss-processor/plugins/suffix-nesting';
import { cssPlugins } from './css-plugins';
console.log('{ "a config": "may log" }');
if (!process.env.FROM_ENV_FILE) throw new Error('the .env file is not loaded');
export default {
	rootDir: process.cwd(),
	integrations: [],
	processors: [lightningCssProcessorPlugin({ plugins: [suffixNesting(), ...cssPlugins] })],
};
`;

let rootDir: string;

function write(file: string, contents: string): void {
	const target = path.join(rootDir, file);
	mkdirSync(path.dirname(target), { recursive: true });
	writeFileSync(target, contents);
}

/** The errors `tsc` reports, each as `<file>(<line>,<column>): <message>`. */
function typeErrors(): string[] {
	const tsc = path.join(repoRoot, 'node_modules/typescript/bin/tsc');
	const { stdout } = spawnSync(process.execPath, [tsc, '-p', rootDir, '--runExternalCode', '--pretty', 'false'], {
		cwd: rootDir,
		encoding: 'utf8',
	});
	return stdout.split('\n').filter((line) => line.includes('): error '));
}

beforeEach(() => {
	rootDir = realpathSync(mkdtempSync(path.join(tmpdir(), 'content-mapper-app-')));
	for (const [name, source] of Object.entries(INSTALLED)) {
		const link = path.join(rootDir, 'node_modules', name);
		mkdirSync(path.dirname(link), { recursive: true });
		symlinkSync(path.join(repoRoot, source), link, 'junction');
	}
	write('package.json', '{ "name": "app", "type": "module" }');
	write(
		'tsconfig.json',
		JSON.stringify({
			compilerOptions: {
				module: 'ESNext',
				moduleResolution: 'bundler',
				strict: true,
				noEmit: true,
				types: [],
				paths: { '@/*': ['./src/*'] },
			},
			contentMappers: [{ package: '@ecopages/core' }],
			include: ['src'],
		}),
	);
	write('.env', 'FROM_ENV_FILE=yes\n');
	write('css-plugins.ts', 'export const cssPlugins = [];\n');
	write('eco.config.ts', CONFIG);
	write('src/ambient.d.ts', `declare module '*.module.css' {\n\tconst classes: any;\n\texport default classes;\n}\n`);
	write('src/button.module.css', '.button { color: red; &--primary { color: blue; } }\n.is-active { top: 0; }\n');
});

afterEach(() => rmSync(rootDir, { recursive: true, force: true }));

describe('the content mapper of @ecopages/core', { timeout: 30_000 }, () => {
	it('types the classes the Processor of the app exports, through a relative path and an alias', () => {
		write(
			'src/right.ts',
			`import styles, { button } from './button.module.css';
import aliased, { button as aliasedButton } from '@/button.module.css';
export const names: string[] = [button, aliasedButton, styles['button--primary'], aliased['is-active']];
`,
		);
		write(
			'src/wrong.ts',
			`import styles, { missing } from './button.module.css';
import aliased, { unknown } from '@/button.module.css';
export const names = [styles.missing, aliased.unknown];
`,
		);

		const errors = typeErrors();

		expect(errors.map((error) => error.replace(/: error (\w+): .*/u, ' $1'))).toEqual([
			'src/wrong.ts(1,18) TS2614',
			'src/wrong.ts(2,19) TS2614',
			'src/wrong.ts(3,30) TS2339',
			'src/wrong.ts(3,47) TS2339',
		]);
		const cache = path.join(rootDir, 'node_modules/.cache/ecopages-config');
		expect(existsSync(cache) ? readdirSync(cache) : []).toEqual([]);
		expect(existsSync(path.join(rootDir, 'node_modules/@types'))).toBe(false);
	});

	it('reports invalid CSS where it is, for every broken file', () => {
		for (let index = 0; index < 7; index += 1)
			write(`src/broken-${index}.module.css`, '.ok { top: 0; }\n.b { : }\n');

		const errors = typeErrors();

		expect(errors).toHaveLength(7);
		for (const error of errors)
			expect(error).toMatch(/^src\/broken-\d\.module\.css\(2,\d+\): error ecopages2: \w/u);
	});

	it('says why no class is typed when the config fails to load, or is missing', () => {
		write('css-plugins.ts', `export const cssPlugins = [];\nthrow new Error('no plugins today');\n`);
		expect(typeErrors()).toEqual([expect.stringMatching(/^tsconfig\.json.*eco\.config\.ts.*no plugins today/u)]);

		rmSync(path.join(rootDir, 'eco.config.ts'));
		expect(typeErrors()).toEqual([expect.stringMatching(/^tsconfig\.json.*no eco\.config\.ts beside/u)]);
	});
});
