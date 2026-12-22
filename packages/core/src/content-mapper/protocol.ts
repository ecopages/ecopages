import type { MappedStylesheet } from './css-module-source.ts';

/** What the process of a project is asked, by the method names of TypeScript's content mapper protocol. */
export type ProjectRequest =
	{ id: number; method: 'openProject' } | { id: number; method: 'transform'; fileName: string; content: string };

export type ProjectResponse =
	{ id: number; result: OpenProjectResult | TransformResult } | { id: number; error: string };

export interface OpenProjectResult {
	configIdentity: string;
	watchedFiles: string[];
	optionDiagnostics: { path: string[]; messageText: string; code: number }[];
}

export interface TransformResult extends MappedStylesheet {
	extension: '.ts';
	diagnostics: { messageText: string; start: number; length: number; code: number }[];
}
