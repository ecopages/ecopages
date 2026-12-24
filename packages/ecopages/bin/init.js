import { downloadTemplate } from 'giget';
import * as prompts from '@clack/prompts';
import { spawn } from 'node:child_process';
import { path } from '@ecopages/file-system/path';
import { parseArgs } from 'node:util';
import { fileSystem } from '@ecopages/file-system';
import { printBrandBanner, withBrandBanner } from './brand.js';
import { normalizeGitSource, officialTemplateRef } from './git-template-source.js';
import { approvePnpmBuilds } from './pnpm-build-approvals.js';

const pkg = JSON.parse(fileSystem.readFileSync(path.fromFileUrl(new URL('../package.json', import.meta.url))));
const templateManifest = JSON.parse(
	fileSystem.readFileSync(path.fromFileUrl(new URL('../templates.json', import.meta.url))),
);
const officialTemplates = [...templateManifest.templates].sort((left, right) => left.order - right.order);
const defaultOfficialTemplate = officialTemplates.find((template) => template.default) ?? officialTemplates[0];

const initOptionDefinitions = {
	template: {
		type: 'string',
	},
	repo: {
		type: 'string',
	},
	from: {
		type: 'string',
	},
	interactive: {
		type: 'boolean',
	},
	'no-interactive': {
		type: 'boolean',
	},
	install: {
		type: 'boolean',
	},
	'no-install': {
		type: 'boolean',
	},
	start: {
		type: 'boolean',
	},
	'no-start': {
		type: 'boolean',
	},
	help: {
		type: 'boolean',
		short: 'h',
	},
};

function getInitCommandHelpText() {
	return [
		'Usage: ecopages init [dir] [options]',
		'',
		'Initialize a new project from a template.',
		'',
		'With no directory in a TTY, starts the interactive project creator.',
		'',
		'Options:',
		'      --template <id>                     Official template ID',
		'      --from <source>                     Community Git template source',
		'      --interactive                       Force interactive mode',
		'      --no-interactive                    Disable interactive mode',
		'      --install                           Install dependencies',
		'      --no-install                        Skip dependency installation',
		'      --start                             Install and start the dev server',
		'      --no-start                          Do not start the dev server',
		'  -h, --help                              Show help',
	].join('\n');
}

function parseExclusiveBoolean(enable, disable, enableFlag, disableFlag) {
	if (enable && disable) {
		throw new Error(`The \`${enableFlag}\` and \`${disableFlag}\` options cannot be used together.`);
	}
	if (enable) return true;
	if (disable) return false;
	return undefined;
}

function parseInitCommandArgs(rawArgs) {
	const { values, positionals } = parseArgs({
		args: rawArgs,
		options: initOptionDefinitions,
		allowPositionals: true,
		strict: true,
	});

	if (values.help) {
		console.log(withBrandBanner(pkg.version, getInitCommandHelpText()));
		return { help: true };
	}

	if (positionals.length > 1) {
		throw new Error('The `init` command accepts at most one target directory argument.');
	}

	if (values.template && values.from) {
		throw new Error('The `--template` and `--from` options cannot be used together.');
	}

	if (values.repo) {
		throw new Error('The `--repo` option was removed. Use `--from <source>` instead.');
	}

	const interactive = parseExclusiveBoolean(
		values.interactive,
		values['no-interactive'],
		'--interactive',
		'--no-interactive',
	);
	const install = parseExclusiveBoolean(values.install, values['no-install'], '--install', '--no-install');
	const start = parseExclusiveBoolean(values.start, values['no-start'], '--start', '--no-start');

	if (start && install === false) {
		throw new Error('The `--start` option requires dependency installation.');
	}

	const dir = positionals[0];
	const useInteractive = interactive ?? (!dir && Boolean(process.stdin.isTTY));

	if (!dir && !useInteractive) {
		throw new Error(
			'A target directory is required outside a TTY. Run `ecopages init --interactive` to use prompts.',
		);
	}

	return {
		dir,
		template: values.template,
		from: values.from,
		interactive: useInteractive,
		install,
		start,
	};
}

function findOfficialTemplate(templateId) {
	const template = officialTemplates.find((candidate) => candidate.id === templateId);
	if (!template) {
		const available = officialTemplates.map((candidate) => candidate.id).join(', ');
		throw new Error(`Unknown official template '${templateId}'. Available templates: ${available}`);
	}

	return template;
}

function detectPackageManager() {
	const userAgent = process.env.npm_config_user_agent || '';
	if (userAgent.startsWith('bun/')) return 'bun';
	if (userAgent.startsWith('pnpm/')) return 'pnpm';
	return 'npm';
}

function getTemplateSource(templateId, source) {
	if (source) return normalizeGitSource(source);
	const officialTemplate = findOfficialTemplate(templateId);
	return `github:ecopages/ecopages/templates/${officialTemplate.source}#${officialTemplateRef(pkg.version)}`;
}

/**
 * Runs a package manager command in the created project.
 *
 * @param continueCommand What the error of a failed command tells the user to run. The project is theirs by now, so a
 * failure leaves it in place.
 */
function runProjectCommand(command, args, cwd, continueCommand) {
	const commandLine = [command, ...args].join(' ');
	return new Promise((resolve, reject) => {
		const fail = (reason) =>
			reject(
				new Error(
					`${commandLine} ${reason}. The project is kept in ${cwd}. Fix the problem above, then run '${continueCommand}'.`,
				),
			);
		const child = spawn(command, args, { cwd, stdio: 'inherit' });
		child.on('error', (error) => fail(`could not run: ${error.message}`));
		child.on('exit', (code, signal) => {
			if (signal) fail(`was terminated by ${signal}`);
			else if (code !== 0) fail(`exited with code ${code ?? 1}`);
			else resolve();
		});
	});
}

function rewriteWorkspaceDependencies(projectPkg) {
	for (const blockName of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
		const block = projectPkg[blockName];
		if (!block || typeof block !== 'object') continue;
		for (const [name, version] of Object.entries(block)) {
			if (version === 'workspace:*') block[name] = pkg.version;
		}
	}
}

function updateProjectManifest(targetDir, packageDirectory, isOfficial) {
	const packagePath = path.join(targetDir, packageDirectory, 'package.json');
	if (!fileSystem.exists(packagePath)) {
		throw new Error(`Template package directory '${packageDirectory}' does not contain a package.json.`);
	}

	const projectPkg = JSON.parse(fileSystem.readFileSync(packagePath));
	projectPkg.name = path.basename(targetDir);
	if (isOfficial) rewriteWorkspaceDependencies(projectPkg);

	if (isOfficial) {
		for (const blockName of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
			const block = projectPkg[blockName];
			if (!block || typeof block !== 'object') continue;
			if (
				Object.values(block).some((version) => typeof version === 'string' && version.startsWith('workspace:'))
			) {
				throw new Error(
					`Template package still contains workspace dependencies in ${path.join(packageDirectory, 'package.json')}.`,
				);
			}
		}
	}

	fileSystem.write(packagePath, `${JSON.stringify(projectPkg, null, 2)}\n`);
	return packagePath;
}

function isCancelled(value) {
	if (prompts.isCancel(value)) {
		prompts.cancel('Project creation cancelled.');
		return true;
	}
	return false;
}

async function promptProjectDirectory() {
	const answer = await prompts.text({
		message: 'Project directory:',
		placeholder: 'my-app',
		validate: (value) => (value.trim().length === 0 ? 'Enter a project directory.' : undefined),
	});
	if (isCancelled(answer)) return null;
	return answer.trim();
}

async function promptTemplateSelection() {
	const answer = await prompts.select({
		message: 'Select a template:',
		options: [
			...officialTemplates.map((template) => ({
				label: template.displayName,
				value: template.id,
				hint: template.description,
			})),
			{
				label: 'Community template',
				value: '__community__',
				hint: 'Use a Git repository or provider source.',
			},
		],
	});
	if (isCancelled(answer)) return null;
	return answer;
}

async function promptCommunityTemplateSource() {
	const sourceAnswer = await prompts.text({
		message: 'Template source:',
		placeholder: 'github:owner/repository#v1.0.0',
		validate: (value) => (value.trim().length === 0 ? 'Enter a Git template source.' : undefined),
	});
	if (isCancelled(sourceAnswer)) return null;
	return sourceAnswer.trim();
}

async function resolveInteractiveTemplateChoice(templateId, source) {
	if (templateId || source) {
		return { templateId, source };
	}

	const answer = await promptTemplateSelection();
	if (answer === null) {
		return null;
	}
	if (answer === '__community__') {
		const communitySource = await promptCommunityTemplateSource();
		if (communitySource === null) {
			return null;
		}
		return { templateId, source: communitySource };
	}
	return { templateId: answer, source };
}

async function promptInstallChoice(packageManager, parsed) {
	if (parsed.start) {
		return true;
	}
	if (parsed.install !== undefined) {
		return parsed.install;
	}
	if (!parsed.interactive) {
		return undefined;
	}

	const answer = await prompts.confirm({
		message: `Install dependencies with ${packageManager}?`,
		initialValue: true,
	});
	if (isCancelled(answer)) return null;
	return answer;
}

async function promptStartChoice(parsed, install) {
	if (parsed.start !== undefined) {
		return parsed.start;
	}
	if (!parsed.interactive || !install) {
		return undefined;
	}

	const answer = await prompts.confirm({ message: 'Start the development server now?', initialValue: false });
	if (isCancelled(answer)) return null;
	return answer;
}

async function collectInitAnswers(parsed) {
	const packageManager = detectPackageManager();
	let dir = parsed.dir;
	let templateId = parsed.template;
	let source = parsed.from;

	if (parsed.interactive && !dir) {
		const promptedDir = await promptProjectDirectory();
		if (promptedDir === null) return null;
		dir = promptedDir;
	}

	if (parsed.interactive) {
		const templateChoice = await resolveInteractiveTemplateChoice(templateId, source);
		if (templateChoice === null) return null;
		templateId = templateChoice.templateId;
		source = templateChoice.source;
	}

	if (!templateId && !source) templateId = defaultOfficialTemplate.id;
	if (parsed.interactive) {
		prompts.log.step(`Resolved template source: ${getTemplateSource(templateId, source)}`);
	}

	const installAnswer = await promptInstallChoice(packageManager, parsed);
	if (installAnswer === null) return null;
	const install = installAnswer ?? false;

	const startAnswer = await promptStartChoice(parsed, install);
	if (startAnswer === null) return null;
	const start = startAnswer ?? false;

	return { dir, templateId, source, packageManager, install, start };
}

/** Whether anything is at `entryPath`, a link that leads nowhere included. */
function entryExists(entryPath) {
	try {
		fileSystem.lstat(entryPath);
		return true;
	} catch (error) {
		if (error.code === 'ENOENT') return false;
		throw error;
	}
}

/**
 * Creates the project folder `dir` from what `prepare` writes, or leaves nothing behind.
 *
 * @remarks
 * `prepare` gets a new folder with the name of the target, inside a temporary one in the nearest folder that exists
 * above it. That is on the target's volume, so the finished project moves into place in one step, and below the same
 * workspace. Whatever appears at the target in the meantime is refused and kept, since a failure removes only the
 * temporary folder.
 */
async function createProjectFolder(dir, prepare) {
	const target = path.resolve(dir);
	const taken = () => new Error(`Target directory already exists: ${dir}`);
	if (entryExists(target)) throw taken();

	const name = path.basename(target);
	let existingParent = path.dirname(target);
	while (!fileSystem.isDirectory(existingParent)) existingParent = path.dirname(existingParent);
	const stagingRoot = fileSystem.mkdtemp(path.join(existingParent, `.${name}-`));
	try {
		const stagedProject = path.join(stagingRoot, name);
		fileSystem.ensureDir(stagedProject);
		await prepare(stagedProject);
		fileSystem.ensureDir(path.dirname(target));
		try {
			fileSystem.moveDirectory(stagedProject, target);
		} catch (error) {
			throw error.code === 'EEXIST' ? taken() : error;
		}
	} finally {
		fileSystem.remove(stagingRoot);
	}
}

export async function runInitCommand(rawArgs, logger) {
	const parsed = parseInitCommandArgs(rawArgs);
	if (parsed.help) return;

	printBrandBanner(pkg.version);
	const answers = await collectInitAnswers(parsed);
	if (!answers) return;

	const { dir, templateId, source, packageManager, install, start } = answers;
	const officialTemplate = source ? null : findOfficialTemplate(templateId);
	const templateSource = getTemplateSource(templateId, source);
	const packageDirectory = officialTemplate?.packageDirectory ?? '.';
	const packageCwd = path.join(dir, packageDirectory);

	if (!parsed.interactive) prompts.log.step(`Resolved template source: ${templateSource}`);
	await createProjectFolder(dir, async (stagedProject) => {
		prompts.log.step(`Downloading ${officialTemplate?.displayName ?? 'community template'}...`);
		await downloadTemplate(templateSource, { dir: stagedProject, force: true });
		prompts.log.step('Preparing project manifest...');
		updateProjectManifest(stagedProject, packageDirectory, Boolean(officialTemplate));
		approvePnpmBuilds(path.join(stagedProject, packageDirectory));
	});
	prompts.log.step(`Project created in ${dir}.`);

	const installCommand = `${packageManager} install`;
	const devCommand = `${packageManager} run dev`;
	const continueWith = (...commands) => [`cd "${packageCwd}"`, ...commands].join(' && ');

	if (install) {
		prompts.log.step(`Installing dependencies with ${packageManager}...`);
		await runProjectCommand(packageManager, ['install'], packageCwd, continueWith(installCommand, devCommand));
	}
	if (start) {
		prompts.log.step('Starting the development server...');
		await runProjectCommand(packageManager, ['run', 'dev'], packageCwd, continueWith(devCommand));
		return;
	}

	const nextSteps = install ? continueWith(devCommand) : continueWith(installCommand, devCommand);
	logger.info(`Project initialized. Run '${nextSteps}'.`);
}
