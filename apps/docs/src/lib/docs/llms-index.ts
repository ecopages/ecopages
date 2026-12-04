import { DOCS_SECTION_CONFIG, DOCS_SECTION_ORDER, type DocsContentEntry } from '@/content/docs';
import { absoluteUrl } from './site-meta';
import { SKILL_REFERENCE_MODULES } from './skill-reference-modules';

export function renderLlmsIndex(entries: readonly DocsContentEntry[], origin: string): string {
	const sections = new Map<string, DocsContentEntry[]>();
	for (const entry of entries) {
		if (entry.llms === false) continue;
		const section = entry.segments[0] ?? 'other';
		const current = sections.get(section) ?? [];
		current.push(entry);
		sections.set(section, current);
	}
	const orderedSections = new Set<string>([...DOCS_SECTION_ORDER, ...[...sections.keys()].sort()]);
	const lines = [
		'# Ecopages Documentation',
		'> Ecopages is a static site generator written in TypeScript.',
		'',
		'## When to use this',
		'',
		'- Scaffold an HTML-first multi-page app with `npx ecopages init`.',
		'- Pick an Integration for your Pages and Layouts.',
		'- Choose a static, dynamic, or revalidating Cache Strategy for each Page.',
		'',
		'## How to read the docs',
		'',
		'- Follow the Markdown links for full page exports. HTML pages advertise the same URLs as alternates.',
		'- For a task-oriented build guide, start with the skill index.',
		'',
		'## CLI',
		'',
		'- Package [ecopages](https://www.npmjs.com/package/ecopages).',
		'- Run with `npx ecopages`, `pnpm dlx ecopages`, or `bunx ecopages`.',
		'',
	];

	for (const section of orderedSections) {
		const pages = sections.get(section);
		if (!pages) continue;
		const knownSection = DOCS_SECTION_ORDER.find((candidate) => candidate === section);
		lines.push(`## ${knownSection ? DOCS_SECTION_CONFIG[knownSection].title : section}`, '');
		for (const page of pages) {
			lines.push(`- [${page.title}](${absoluteUrl(`/docs/${page.slug}.md`, origin)})`);
		}
		lines.push('');
	}

	lines.push('## Agent skill', '', `- [Skill index](${absoluteUrl('/skill.txt', origin)})`);
	for (const module of SKILL_REFERENCE_MODULES) {
		lines.push(`- [${module.title}](${absoluteUrl(`/skill/${module.path}`, origin)})`);
	}
	return `${lines.join('\n')}\n`;
}
