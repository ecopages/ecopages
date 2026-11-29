import { defineGet } from '@ecopages/core';
import { SKILL_REFERENCE_MODULES } from '@/lib/docs/skill-reference-modules';

export const paths = () => [{ params: {} }];

export const GET = defineGet({
	handler: () =>
		new Response(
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
			{ headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
		),
});
