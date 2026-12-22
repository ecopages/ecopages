import { describe, expect, it } from 'vitest';
import { stylesheetFileTypes } from './stylesheet-file-types.ts';

describe('stylesheetFileTypes', () => {
	it('types each extension, and its CSS Modules only when the capability scopes them', () => {
		const types = stylesheetFileTypes([
			{ kind: 'stylesheet', extensions: ['*.{scss, SASS}', '.css'], cssModules: true },
			{ kind: 'stylesheet', extensions: ['*.less'] },
			{ kind: 'image', extensions: ['*.png'] },
		]);

		expect(Object.keys(types).sort()).toEqual(['.less', '.module.sass', '.module.scss', '.sass', '.scss']);
	});

	it('keeps the class map of a CSS Module extension the capability also lists by itself', () => {
		const listed = (extensions: string[]) =>
			stylesheetFileTypes([{ kind: 'stylesheet', extensions, cssModules: true }])['.module.scss'];

		expect(listed(['*.scss', '*.module.scss'])).toContain('export default classes;');
		expect(listed(['*.module.scss', '*.scss'])).toContain('export default classes;');
	});

	it('types nothing for .css alone, a Processor with no stylesheet capability, or none', () => {
		expect(stylesheetFileTypes([{ kind: 'stylesheet', extensions: ['*.css'], cssModules: true }])).toEqual({});
		expect(stylesheetFileTypes([{ kind: 'image', extensions: ['*.scss'] }])).toEqual({});
		expect(stylesheetFileTypes([])).toEqual({});
	});
});
