import { describe, expect, it } from 'vitest';
import { eco } from './eco.ts';
import { mergePageDependencies } from './page-dependency-contributions.ts';
import type { EcoComponentDependencies } from '../types/contracts.ts';

describe('page-dependency-contributions', () => {
	describe('mergePageDependencies', () => {
		it('returns undefined when both inputs are undefined', () => {
			expect(mergePageDependencies(undefined, undefined)).toBeUndefined();
		});

		it('returns additional when base is undefined', () => {
			const entryDeps = { stylesheets: ['./post.css'], ownerFile: '/content/post.mdx' };
			expect(mergePageDependencies(undefined, entryDeps)).toEqual(entryDeps);
		});

		it('returns base when additional is undefined', () => {
			const baseDeps = { stylesheets: ['./page.css'] };
			expect(mergePageDependencies(baseDeps, undefined)).toEqual(baseDeps);
		});

		it('keeps file-owned contributions separate instead of flattening relative paths', () => {
			const Button = eco.component({
				identity: { id: 'btn', file: '/app/btn.kita.tsx', integration: 'kitajs' },
				render: () => '',
			});
			const Counter = eco.component({
				identity: { id: 'cnt', file: '/app/cnt.kita.tsx', integration: 'kitajs' },
				render: () => '',
			});

			const base = {
				stylesheets: ['./page.css', './shared.css'],
				scripts: ['./page.js'],
				components: [Button],
			};
			const additional = {
				stylesheets: ['./shared.css', './entry.css'],
				scripts: ['./entry.js'],
				components: [Button, Counter],
				ownerFile: '/app/content/post.mdx',
			};

			expect(mergePageDependencies(base, additional)).toEqual({
				contributions: [
					{
						stylesheets: ['./page.css', './shared.css'],
						scripts: ['./page.js'],
						components: [Button],
					},
					{
						stylesheets: ['./shared.css', './entry.css'],
						scripts: ['./entry.js'],
						components: [Button, Counter],
						ownerFile: '/app/content/post.mdx',
					},
				],
			});
		});

		it('rejects a bag that still declares modules', () => {
			const removed = { modules: ['react-aria-components{Table}'] } as EcoComponentDependencies;

			expect(() => mergePageDependencies(removed, {})).toThrow(/dependencies\.modules` was removed/);
			expect(() => mergePageDependencies({ scripts: ['./a.script.ts'] }, removed)).toThrow(
				/dependencies\.modules` was removed/,
			);
		});
	});
});
