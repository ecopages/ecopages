import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import ts from 'typescript';

/**
 * Compiles the kit's JSX components and custom elements into `lib/`, as JavaScript and declarations Node and a
 * bundler load as published, the way `@ecopages/radiant-ui` ships its components.
 *
 * @remarks
 * Each file is transpiled on its own, so `lib/` holds only these folders. They reach the kit's other modules through
 * its package exports (`@ecopages/docs-kit/components`, `/config`, `/highlight`), which stay external. The output
 * keeps the tsconfig's JSX runtime and decorators. Type checking is `pnpm typecheck`, over the sources.
 *
 * Run with: pnpm --filter @ecopages/docs-kit build
 */
const packageDir = path.resolve(path.dirname(path.fromFileUrl(import.meta.url)), '..');
const sourceDir = path.join(packageDir, 'src');
const outputDir = path.join(packageDir, 'lib');
const compiledFolders = ['layouts', 'code-tabs', 'elements', 'client', 'page'];

function readCompilerOptions(): ts.CompilerOptions {
	const configPath = path.join(packageDir, 'tsconfig.json');
	const { config, error } = ts.readConfigFile(configPath, ts.sys.readFile);
	if (error) {
		throw new Error(ts.flattenDiagnosticMessageText(error.messageText, '\n'));
	}
	const { options } = ts.parseJsonConfigFileContent(config, ts.sys, packageDir);
	return { ...options, noEmit: false, rewriteRelativeImportExtensions: true, sourceMap: false };
}

/** Points relative `.ts` and `.tsx` specifiers at the emitted `.js` files, which declaration emit leaves as written. */
function rewriteRelativeSpecifiers(content: string): string {
	return content.replace(/(["'])(\.{1,2}\/[^"'\n]+?)\.tsx?\1/g, '$1$2.js$1');
}

function formatDiagnostics(diagnostics: readonly ts.Diagnostic[]): string {
	return ts.formatDiagnostics(diagnostics, {
		getCanonicalFileName: (fileName) => fileName,
		getCurrentDirectory: () => packageDir,
		getNewLine: () => '\n',
	});
}

const files = await fileSystem.glob(
	compiledFolders.map((folder) => `${folder}/**/*.{ts,tsx}`),
	{ cwd: sourceDir, ignore: ['**/*.test.ts', '**/*.test.*.ts', '**/*.d.ts'] },
);
const compilerOptions = readCompilerOptions();
const failures: string[] = [];

fileSystem.ensureDir(outputDir, true);

for (const file of files.sort()) {
	const sourcePath = path.join(sourceDir, file);
	const source = fileSystem.readFileSync(sourcePath);
	const outputBase = path.join(outputDir, file.replace(/\.tsx?$/, ''));
	const javascript = ts.transpileModule(source, { compilerOptions, fileName: sourcePath, reportDiagnostics: true });
	const declaration = ts.transpileDeclaration(source, {
		compilerOptions,
		fileName: sourcePath,
		reportDiagnostics: true,
	});
	const diagnostics = [...(javascript.diagnostics ?? []), ...(declaration.diagnostics ?? [])];
	if (diagnostics.length > 0) {
		failures.push(formatDiagnostics(diagnostics));
		continue;
	}
	fileSystem.write(`${outputBase}.js`, javascript.outputText);
	fileSystem.write(`${outputBase}.d.ts`, rewriteRelativeSpecifiers(declaration.outputText));
}

if (failures.length > 0) {
	console.error(failures.join('\n'));
	process.exitCode = 1;
} else {
	console.log(`Compiled ${files.length} files into ${path.relative(packageDir, outputDir)}/`);
}
