import { eco } from '@ecopages/core';
import { SKILL_REFERENCE_MODULES } from '@/lib/docs/skill-reference-modules';

export default eco.file({
	content: () =>
		[
			'# Ecopages Agent Skill',
			'',
			'Start with the main skill, then read the reference module relevant to your task.',
			'',
			...SKILL_REFERENCE_MODULES.map(({ title, path }) => `- [${title}](/skill/${path})`),
			'',
			'For full documentation, use [llms.txt](/llms.txt).',
			'',
		].join('\n'),
});
