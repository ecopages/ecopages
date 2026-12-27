import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { forgetPackageReach, getPackageReach, readModuleLoads } from './package-reach.ts';

describe('readModuleLoads', () => {
	it('lists what a module loads in source order, without types, require() and computed names', () => {
		const source = `import type { A } from './types';
import { type B } from './types-too';
export * from './star';
import './effect.css';
import value, * as all from './values';
import data from './data.json' with { type: 'json' };
export { type C } from './type-export';
export { named } from './named';
const later = () => import('./later');
const late = () => import('./late.json', { with: { type: 'json' } });
const computed = (name) => import(name);
require('./required');
`;
		const load = { dynamic: false, sideEffect: false, attributed: false };
		expect(readModuleLoads('/kit/index.ts', source)).toEqual([
			{ ...load, specifier: './star' },
			{ ...load, specifier: './effect.css', sideEffect: true },
			{ ...load, specifier: './values' },
			{ ...load, specifier: './data.json', attributed: true },
			{ ...load, specifier: './named' },
			{ ...load, specifier: './later', dynamic: true },
			{ ...load, specifier: './late.json', dynamic: true, attributed: true },
		]);
	});
});

describe('getPackageReach', () => {
	let root: string;
	let reads = 0;
	const write = (files: Record<string, string>) => {
		for (const [name, source] of Object.entries(files)) {
			const file = path.join(root, name);
			mkdirSync(path.dirname(file), { recursive: true });
			writeFileSync(file, source);
		}
	};
	const reach = () =>
		getPackageReach(root, () => ({
			clearLookups: () => {},
			follow: (importer, { specifier }) => {
				reads++;
				if (specifier.endsWith('.css')) return true;
				const module = path.resolve(path.dirname(importer), specifier);
				return existsSync(module) && readFileSync(module, 'utf8').includes('stop')
					? { stoppedAt: module }
					: module;
			},
		}));
	const reaches = (file: string) => reach().reaches(path.join(root, file));
	const collect = (file: string) =>
		reach()
			.collect(path.join(root, file))
			.map(({ module, loads }) => [path.basename(module), ...loads.map(({ specifier }) => specifier)]);

	beforeEach(() => {
		root = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-reach-'))));
		reads = 0;
	});
	afterEach(() => rmSync(root, { recursive: true, force: true }));

	it('answers every module of a cycle, whichever is asked first', () => {
		write({
			'node_modules/kit/a.js': "import './b.js';",
			'node_modules/kit/b.js': "import './a.js';\nimport './c.js';",
			'node_modules/kit/c.js': "import './b.js';\nimport './c.css';",
			'node_modules/kit/apart.js': "import './other.js';",
			'node_modules/kit/other.js': "import './apart.js';",
		});

		const answers = ['b', 'a', 'c', 'apart', 'other'].map((name) => reaches(`node_modules/kit/${name}.js`));

		expect(answers).toEqual([true, true, true, false, false]);
	});

	it('collects each module once, before those it loads, however they import each other', () => {
		const names = Array.from({ length: 60 }, (_, index) => `m${index}`);
		write({
			'node_modules/kit/index.js': names.map((name) => `export * from './${name}.js';`).join('\n'),
			...Object.fromEntries(
				names.map((name, index) => [
					`node_modules/kit/${name}.js`,
					[
						`import './${name}.css';`,
						`import './index.js';`,
						`import './m${(index + 2) % 60}.js';`,
						`import './m${(index + 1) % 60}.js';`,
					].join('\n'),
				]),
			),
		});

		const collected = collect('node_modules/kit/index.js');

		expect(collected.slice(0, 3)).toEqual([['index.js'], ['m0.js', './m0.css'], ['m2.js', './m2.css']]);
		expect(collected).toHaveLength(61);
	});

	it('takes a file it cannot read for one that loads nothing', () => {
		write({ 'node_modules/kit/a.js': "import './missing.js';" });

		expect(reaches('node_modules/kit/a.js')).toBe(false);
	});

	it('keeps what it knows of an installed library that a linked package reached first', () => {
		write({
			'linked/a.js': "import '../node_modules/icons/index.js';",
			'node_modules/icons/index.js': "import './one.js';\nimport './two.js';",
			'node_modules/icons/one.js': "import './two.js';",
			'node_modules/icons/two.js': '',
		});
		expect(reaches('linked/a.js')).toBe(false);
		const readsOfAll = reads;
		reads = 0;

		forgetPackageReach('linked');

		expect(reaches('linked/a.js')).toBe(false);
		expect(reads).toBe(1);
		expect(readsOfAll).toBe(4);
	});

	it('asks an installed module again after a change to the linked one that stopped the walk', () => {
		write({
			'node_modules/kit/a.js': "import '../../linked/card.js';",
			'linked/card.js': "/* stop */ import './card.css';",
		});
		expect(reaches('node_modules/kit/a.js')).toBe(false);
		expect(collect('node_modules/kit/a.js')).toEqual([['a.js']]);
		write({ 'linked/card.js': "import './card.css';" });

		forgetPackageReach('linked');

		expect(reaches('node_modules/kit/a.js')).toBe(true);
		expect(collect('node_modules/kit/a.js')).toEqual([['a.js'], ['card.js', './card.css']]);
	});

	it('keeps an answer until a linked package changes, or for an installed one until an install', () => {
		write({
			'node_modules/kit/a.js': "import './b.js';",
			'node_modules/kit/b.js': '',
			'node_modules/kit/uses-linked.js': "import '../../linked/a.js';",
			'node_modules/kit/uses-linked-later.js': "import './uses-linked.js';",
			'linked/a.js': '',
		});
		const ask = () =>
			['kit/a.js', 'kit/uses-linked-later.js', '../linked/a.js'].map((file) => reaches(`node_modules/${file}`));
		expect(ask()).toEqual([false, false, false]);
		const afterFirst = reads;
		write({ 'node_modules/kit/b.js': "import './b.css';", 'linked/a.js': "import './a.css';" });

		expect(ask()).toEqual([false, false, false]);
		expect(reads).toBe(afterFirst);
		forgetPackageReach('linked');
		expect(ask()).toEqual([false, true, true]);
		forgetPackageReach('all');
		expect(ask()).toEqual([true, true, true]);
	});
});
