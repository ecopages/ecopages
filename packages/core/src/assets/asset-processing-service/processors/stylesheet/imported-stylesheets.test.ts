import fs from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { expect, onTestFinished, test } from 'vitest';
import { listImportedStylesheets } from './imported-stylesheets.ts';

test('lists the stylesheets the imports and references of a source reach, by the path a file watcher reports', () => {
	const root = path.fromNative(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-imported-css-'))));
	onTestFinished(() => fs.rmSync(root, { recursive: true, force: true }));
	const write = (file: string, source: string) => {
		const target = path.join(root, file);
		fs.mkdirSync(path.dirname(target), { recursive: true });
		fs.writeFileSync(target, source);
		return target;
	};
	write('app/tsconfig.json', JSON.stringify({ compilerOptions: { paths: { '@/*': ['./src/*'] } } }));
	write('ui/package.json', JSON.stringify({ name: '@acme/ui', exports: { './styles.css': './src/styles.css' } }));
	const styles = write('ui/src/styles.css', "@import './tokens.css' layer(tokens);");
	const tokens = write('ui/src/tokens.css', "@import './styles.css';\n:root { --accent: red; }");
	const theme = write('ui/src/theme.css', "@import './palette.pcss';");
	const palette = write('ui/src/palette.pcss', "@import './shades.postcss';");
	const shades = write('ui/src/shades.postcss', '');
	write('ui/src/secret.txt', '');
	write('app/node_modules/installed/package.json', JSON.stringify({ name: 'installed' }));
	write('app/node_modules/installed/index.css', '.installed {}');
	fs.mkdirSync(path.join(root, 'app/node_modules/@acme'), { recursive: true });
	fs.symlinkSync(path.join(root, 'ui'), path.join(root, 'app/node_modules/@acme/ui'), 'dir');
	const sibling = write('app/src/sibling.css', "@import './app.css';");
	const aliased = write('app/src/theme/aliased.css', '');
	const source = [
		"/* @import './commented.css'; */",
		'@import "https://example.com/remote.css";',
		"@import 'sibling.css' source(none);",
		"@import '@/theme/aliased.css';",
		'@import url("@acme/ui/styles.css") screen;',
		"@import 'installed/index.css';",
		'@reference "../../ui/src/theme.css";',
		"@import '../../ui/src/secret.txt';",
		"@import './missing.css';",
		"@import '@acme/missing/styles.css';",
	].join('\n');
	const stylesheet = write('app/src/app.css', source);

	expect(listImportedStylesheets(path.join(root, 'app'), source, stylesheet)).toEqual([
		sibling,
		aliased,
		styles,
		tokens,
		theme,
		palette,
		shades,
	]);
	expect(listImportedStylesheets(path.join(root, 'app'), source, path.join(root, 'app/src/app.scss'))).toEqual([]);
});
