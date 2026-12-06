import { fileSystem } from '@ecopages/file-system';
import { compileClassicScript } from '../assets/asset-processing-service/processors/script/classic-script-compiler.ts';

/**
 * Rejects a local `<script src>` without `type="module"` whose file cannot be a classic script.
 *
 * @remarks
 * Classic scripts keep classic semantics, as Parcel does: the browser runs them where they
 * are written, and their top-level functions and variables are globals other scripts use.
 * Each file is compiled on its own as a script (see `compileClassicScript`). Compiling here as
 * well as in the asset pipeline lets the error name the HTML file. It runs when the build or dev
 * compiles the HTML file (`loadHtmlPageModule`), so a sealed start loads no compiler.
 *
 * @throws When the file cannot be a classic script. The message names the HTML file, and asks
 * for `type="module"` when that would make it work.
 */
export function assertClassicScriptFile(file: string, reference: string, filepath: string): void {
	const compiled = compileClassicScript(filepath, fileSystem.readFileSync(filepath).toString(), { minify: false });
	if ('problem' in compiled) {
		const { reason, needsModule } = compiled.problem;
		throw new Error(
			needsModule
				? `[ecopages] ${file}: "${reference}" ${reason}, which a classic script cannot. Add type="module" to its <script> tag.`
				: `[ecopages] ${file}: "${reference}" ${reason}`,
		);
	}
}
