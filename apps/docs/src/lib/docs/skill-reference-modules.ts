import { AGENT_SKILLS_ROOT } from '@ecopages/docs-kit/config';

/** The folder of the Building with Ecopages skill, relative to `src/`. */
export const ECOPAGES_SKILL_DIR = 'agent-skills/building-with-ecopages';

/** The Site Path the kit serves the Building with Ecopages skill under: its `SKILL.md` name. */
export const ECOPAGES_SKILL_ROOT = `${AGENT_SKILLS_ROOT}/building-with-ecopages`;

/** The skill's files, entry first, which `llms.txt` lists. */
export const SKILL_REFERENCE_MODULES = [
	{ title: 'Skill entry', path: 'SKILL.md' },
	{ title: 'Getting started', path: 'reference/getting-started.md' },
	{ title: 'Core', path: 'reference/core.md' },
	{ title: 'Integrations', path: 'reference/integrations.md' },
	{ title: 'Processors and plugins', path: 'reference/processors-and-plugins.md' },
	{ title: 'Server', path: 'reference/server.md' },
	{ title: 'Styling', path: 'reference/styling.md' },
	{ title: 'Full-stack', path: 'reference/full-stack.md' },
] as const;
