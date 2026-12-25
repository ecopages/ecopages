const SHELL_LANG = 'shellscript';
const DEFAULT_LANG = 'tsx';

const LANG_BY_EXTENSION: Record<string, string> = {
	ts: 'typescript',
	tsx: 'tsx',
	js: 'javascript',
	jsx: 'jsx',
	mjs: 'javascript',
	json: 'json',
	css: 'css',
	html: 'html',
	mdx: 'mdx',
	sh: SHELL_LANG,
};

const SHELL_COMMAND = /^\s*(?:\$\s*)?(?:npm|npx|pnpm|pnpx|yarn|bun|bunx|deno|node|git|cd|curl|echo|ecopages)\b/;

/**
 * Picks the language of a labelled code sample, such as a code tab: an explicit `lang`, then the extension of a
 * file-like label, then shell for install commands, and `tsx` otherwise.
 *
 * @remarks
 * The highlighter and the extractor both call it, so a tab's Markdown fence names the language its HTML was
 * highlighted as.
 */
export function inferCodeLang(sample: { label: string; code: string; lang?: string }): string {
	if (sample.lang) {
		return sample.lang;
	}
	const extension = sample.label.match(/\.([a-z]+)$/i)?.[1]?.toLowerCase();
	if (extension && Object.hasOwn(LANG_BY_EXTENSION, extension)) {
		return LANG_BY_EXTENSION[extension]!;
	}
	return SHELL_COMMAND.test(sample.code) ? SHELL_LANG : DEFAULT_LANG;
}
