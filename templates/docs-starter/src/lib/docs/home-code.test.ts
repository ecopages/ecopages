import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { HOME_CODE_TABS } from './home-code';

const appRoot = new URL('../../../', import.meta.url);

test.each(HOME_CODE_TABS)('the $label tab is cut from $file, its lines in order', ({ code, file }) => {
	const fileLines = readFileSync(new URL(file, appRoot), 'utf8').split('\n');
	let at = 0;
	for (const line of code.split('\n')) {
		if (/^\s*\/\/ \.\.\.$/u.test(line)) continue;
		const found = fileLines.indexOf(line, at);
		expect(found, `${file} has no line "${line}" after line ${at}`).toBeGreaterThanOrEqual(0);
		at = found + 1;
	}
});
