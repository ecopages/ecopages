import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { parse as parseYaml } from 'yaml';

/** The JSON Schema of the Agent Skills Discovery index the kit writes. */
export const AGENT_SKILLS_DISCOVERY_SCHEMA = 'https://schemas.agentskills.io/discovery/0.2.0/schema.json';

/** One published skill: its folder, the name and description its `SKILL.md` declares, and its Markdown files. */
export type AgentSkill = {
	name: string;
	description: string;
	/** The skill's folder, absolute. */
	dir: string;
	/** Every `.md` file of the folder, relative to it, `SKILL.md` first. */
	files: readonly string[];
};

/** One entry of the discovery index. */
export type AgentSkillsIndexEntry = {
	name: string;
	type: 'skill-md';
	description: string;
	url: string;
	digest: string;
};

/** The discovery index, `/.well-known/agent-skills/index.json`. */
export type AgentSkillsIndex = {
	$schema: string;
	skills: AgentSkillsIndexEntry[];
};

/** Agent Skills naming: 1 to 64 lowercase letters, digits and single hyphens, with no hyphen at either end. */
const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const MAX_NAME_LENGTH = 64;
const MAX_DESCRIPTION_LENGTH = 1024;

function fail(problem: string): never {
	throw new Error(`[@ecopages/docs-kit] features.agentSkills: ${problem}`);
}

/** The YAML frontmatter of a `SKILL.md`, or an empty object when it has none. */
function readFrontmatter(source: string, file: string): Record<string, unknown> {
	const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(source);
	if (!match) fail(`${file} has no YAML frontmatter with a name and a description.`);
	const data: unknown = parseYaml(match[1]!);
	if (typeof data !== 'object' || data === null || Array.isArray(data)) {
		fail(`${file} has frontmatter that is not a YAML mapping.`);
	}
	return data as Record<string, unknown>;
}

/**
 * Reads the skills of `features.agentSkills.skills`, each folder relative to `srcDir`.
 *
 * @throws When a folder has no `SKILL.md`, its frontmatter lacks a valid `name` or `description`, its name is not
 * its folder's name, as the Agent Skills specification requires, or two skills share a name, so the build fails
 * instead of publishing an index agents would reject.
 */
export async function readAgentSkills(srcDir: string, dirs: readonly string[]): Promise<AgentSkill[]> {
	const skills: AgentSkill[] = [];
	for (const relativeDir of dirs) {
		const dir = path.join(srcDir, relativeDir);
		const skillFile = path.join(dir, 'SKILL.md');
		if (!fileSystem.exists(skillFile)) fail(`${skillFile} does not exist.`);
		const frontmatter = readFrontmatter(await fileSystem.readFile(skillFile), skillFile);
		const { name, description } = frontmatter;
		if (typeof name !== 'string' || name.length > MAX_NAME_LENGTH || !SKILL_NAME.test(name)) {
			fail(
				`${skillFile}: name must be 1 to ${MAX_NAME_LENGTH} lowercase letters, digits and single hyphens, with no hyphen at either end.`,
			);
		}
		if (typeof description !== 'string' || description.trim() === '') {
			fail(`${skillFile}: description must be a non-empty string.`);
		}
		if (description.length > MAX_DESCRIPTION_LENGTH) {
			fail(`${skillFile}: description must be at most ${MAX_DESCRIPTION_LENGTH} characters.`);
		}
		if (path.basename(dir) !== name) {
			fail(`${dir}: the folder must be named after its skill, "${name}" in ${skillFile}.`);
		}
		if (skills.some((skill) => skill.name === name)) fail(`two skills are named "${name}".`);
		const others = (await fileSystem.glob(['**/*.md'], { cwd: dir }))
			.map((file) => path.fromNative(file))
			.filter((file) => file !== 'SKILL.md')
			.sort();
		skills.push({ name, description: description.trim(), dir, files: ['SKILL.md', ...others] });
	}
	return skills;
}

/**
 * The file a skill serves at `<name>/<path>.md`, or `undefined` when no skill of `dirs` has that name or that file.
 *
 * @remarks
 * A skill's folder is named after it, which {@link readAgentSkills} enforces for the paths, so the folder is found
 * by its name and the one file checked, with no `SKILL.md` read, glob or validation per request.
 */
export function findAgentSkillFile(
	srcDir: string,
	dirs: readonly string[],
	segments: readonly string[],
): string | undefined {
	const [name, ...rest] = segments;
	if (!name || rest.length === 0 || rest.some((segment) => segment === '' || segment.startsWith('.'))) {
		return undefined;
	}
	const dir = dirs
		.map((relativeDir) => path.join(srcDir, relativeDir))
		.find((candidate) => path.basename(candidate) === name);
	if (!dir) return undefined;
	const file = path.join(dir, `${rest.join('/')}.md`);
	return fileSystem.exists(file) ? file : undefined;
}

/**
 * The discovery index of `skills`: one `skill-md` entry per skill, with the SHA-256 digest of its `SKILL.md`.
 *
 * @remarks
 * Each `url` is relative, `<name>/SKILL.md`, which a client resolves against the index URL, so the index holds
 * whatever `basePath` the site is served under.
 */
export function renderAgentSkillsIndex(skills: readonly AgentSkill[]): AgentSkillsIndex {
	return {
		$schema: AGENT_SKILLS_DISCOVERY_SCHEMA,
		skills: skills.map((skill) => ({
			name: skill.name,
			type: 'skill-md',
			description: skill.description,
			url: `${skill.name}/SKILL.md`,
			digest: `sha256:${fileSystem.hash(path.join(skill.dir, 'SKILL.md'))}`,
		})),
	};
}
