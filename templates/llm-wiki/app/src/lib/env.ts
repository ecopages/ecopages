import { z } from 'zod';

/**
 * Validates all environment variables at startup. Fails fast on invalid configuration.
 *
 * @remarks
 * The `ecopages` commands load the app's `.env` files, and `lint:wiki` loads `.env`. The folders have no default here:
 * `resolveVaultDir()` and `resolveSourcesDir()` derive it from the app folder.
 */
function loadAndValidateEnv() {
	const envSchema = z.object({
		ECOPAGES_BASE_URL: z.string().url().default('http://localhost:3333'),

		WIKI_DIR: z.string().optional(),

		SOURCES_DIR: z.string().optional(),

		WIKI_CATEGORY_MODE: z.enum(['auto', 'frontmatter', 'directory']).default('auto'),

		WIKI_HOME_SLUG: z.string().optional(),

		OBSIDIAN_VAULT_PATH: z.string().optional(),
		LLM_WIKI_OBSIDIAN_SUBDIR: z.string().default('llm-wiki'),
	});

	const parsed = envSchema.safeParse(process.env);

	if (!parsed.success) {
		console.error('[env] Invalid environment variables:');
		for (const issue of parsed.error.issues) {
			console.error(`  ${issue.path.join('.')}: ${issue.message}`);
		}
		process.exit(1);
	}

	return parsed.data;
}

export const env = loadAndValidateEnv();
