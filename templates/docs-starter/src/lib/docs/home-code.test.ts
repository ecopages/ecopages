import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { HOME_CODE_TABS } from './home-code';

const appRoot = new URL('../../../', import.meta.url);

const OMISSION = /^\s*\/\/ \.\.\.$/u;

test.each(HOME_CODE_TABS)(
	'the $label tab is cut from $file: lines in order, adjacent unless a // ... line marks an omission',
	({ code, file }) => {
		const fileLines = readFileSync(new URL(file, appRoot), 'utf8').split('\n');
		let at = 0;
		let skipping = true;
		for (const line of code.split('\n')) {
			if (OMISSION.test(line)) {
				skipping = true;
				continue;
			}
			const found = skipping ? fileLines.indexOf(line, at) : fileLines[at] === line ? at : -1;
			expect(
				found,
				`${file} has no line "${line}" ${skipping ? 'after' : 'at'} line ${at + 1}`,
			).toBeGreaterThanOrEqual(0);
			at = found + 1;
			skipping = false;
		}
	},
);
