import { describe, expect, it } from 'vitest';
import { inferCodeLang } from './code-lang.ts';

describe('inferCodeLang', () => {
	it('prefers an explicit lang', () => {
		expect(inferCodeLang({ label: 'x', code: 'npm i', lang: 'json' })).toBe('json');
	});

	it('uses the label extension, then shell for install commands, then tsx', () => {
		expect(inferCodeLang({ label: 'eco.config.ts', code: 'const a = 1' })).toBe('typescript');
		expect(inferCodeLang({ label: 'bun', code: 'bun add @ecopages/core' })).toBe('shellscript');
		expect(inferCodeLang({ label: 'Lightning CSS', code: 'export default {}' })).toBe('tsx');
		expect(inferCodeLang({ label: 'User.constructor', code: 'new User()' })).toBe('tsx');
	});
});
