import { describe, expect, it } from 'vitest';
import { serializeStylesheetModuleDeclarations } from './stylesheet-module-declarations.ts';

describe('serializeStylesheetModuleDeclarations', () => {
	it('declares the plain and the module pattern of each extension, the module pattern first', () => {
		const text = serializeStylesheetModuleDeclarations([
			{ kind: 'stylesheet', extensions: ['*.{scss, SASS}', '.css'], cssModules: true },
			{ kind: 'image', extensions: ['*.png'] },
		]);

		expect(text.match(/declare module '[^']+'/gu)).toEqual([
			`declare module '*.module.scss'`,
			`declare module '*.scss'`,
			`declare module '*.module.sass'`,
			`declare module '*.sass'`,
		]);
	});

	it('declares nothing for .css alone, a Processor with no stylesheet capability, or none', () => {
		expect(
			serializeStylesheetModuleDeclarations([{ kind: 'stylesheet', extensions: ['*.css'], cssModules: true }]),
		).toBe('');
		expect(serializeStylesheetModuleDeclarations([{ kind: 'image', extensions: ['*.scss'] }])).toBe('');
		expect(serializeStylesheetModuleDeclarations([])).toBe('');
	});
});
