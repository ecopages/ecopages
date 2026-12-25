import type { ModuleType } from 'rolldown';

const PARSER_LANGUAGES = ['js', 'jsx', 'ts', 'tsx'] as const;

export function parserLanguage(moduleType: ModuleType): (typeof PARSER_LANGUAGES)[number] {
	return PARSER_LANGUAGES.find((language) => language === moduleType) ?? 'js';
}
