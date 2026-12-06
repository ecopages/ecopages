import { afterEach, describe, expect, it, vi } from 'vitest';
import { ENTRY_COMMAND_FLAGS } from './entry-command-flags.ts';
import { isProductionExport, parseCliArgs, readEntryMode, resolveEntryCommand } from './parse-cli-args.ts';
import { getNodeEnvironment, isDevelopmentRuntime, isProductionRuntime } from './runtime.ts';

const originalArgv = [...process.argv];

afterEach(() => {
	process.argv = [...originalArgv];
	vi.unstubAllEnvs();
});

describe('parseCliArgs', () => {
	it.each(['true', '1'])('parses preview serve-only from env value %s', (value) => {
		vi.stubEnv('ECOPAGES_MODE', 'preview');
		vi.stubEnv('ECOPAGES_PREVIEW_SERVE_ONLY', value);
		process.argv = ['node', '/app/app.ts'];

		expect(parseCliArgs()).toMatchObject({ preview: true, serveOnly: true });
	});

	it.each(['dev', 'build', 'preview'])('does not also report start for the %s mode', (mode) => {
		vi.stubEnv('ECOPAGES_MODE', mode);
		process.argv = ['node', '/app/app.ts'];

		expect(parseCliArgs()).toMatchObject({ start: false, [mode]: true });
	});

	it('parses the entry flags the launcher passes', () => {
		vi.stubEnv('ECOPAGES_MODE', 'build');
		process.argv = ['node', '/app/app.ts', '--keep-going'];

		expect(parseCliArgs()).toMatchObject({ build: true, keepGoing: true });
	});

	it.each(Object.keys(ENTRY_COMMAND_FLAGS))('parses the declared entry flag --%s', (flag) => {
		process.argv = ['node', '/app/app.ts', `--${flag}`];

		expect(() => parseCliArgs()).not.toThrow();
	});

	it.each([
		['dev', 'production', isDevelopmentRuntime],
		['build', 'development', isProductionRuntime],
		['preview', 'development', isProductionRuntime],
		['start', 'development', isProductionRuntime],
	] as const)('sets the runtime mode of the %s mode the launcher set, over NODE_ENV %s', (mode, ambient, check) => {
		vi.stubEnv('NODE_ENV', ambient);
		vi.stubEnv('ECOPAGES_MODE', mode);
		process.argv = ['node', '/app/app.ts'];

		parseCliArgs();

		expect(check()).toBe(true);
	});

	it('starts a host program with --dev of its own in no dev mode, and keeps its NODE_ENV', () => {
		vi.stubEnv('ECOPAGES_MODE', undefined);
		vi.stubEnv('NODE_ENV', 'test');
		process.argv = ['node', '/host/server.js', '--dev', '--build', '--port', '4321'];

		expect(parseCliArgs()).toMatchObject({ start: true, dev: false, build: false, preview: false });
		expect(getNodeEnvironment()).toBe('test');
	});
});

describe('resolveEntryCommand', () => {
	it.each([
		['build', [], { build: true, preview: false, serveOnly: false }, true],
		['build', ['--keep-going'], { build: true, keepGoing: true }, true],
		['preview', [], { preview: true, serveOnly: false }, true],
		['preview', ['--serve-only'], { preview: true, serveOnly: true }, false],
		['dev', [], { dev: true, start: false }, false],
		['start', [], { start: true }, false],
		[undefined, ['--build'], { build: false, start: true }, false],
		[undefined, ['--preview'], { preview: false, start: true }, false],
		[undefined, ['--dev'], { dev: false, start: true }, false],
		[undefined, [], { start: true }, false],
	] as const)('reads mode %s with flags %j', (mode, flags, expected, productionExport) => {
		const command = resolveEntryCommand(['node', '/app/app.ts', ...flags], {
			environment: mode === undefined ? {} : { ECOPAGES_MODE: mode },
		});

		expect(command).toMatchObject(expected);
		expect(isProductionExport(command)).toBe(productionExport);
	});

	it('reads serve-only from the environment', () => {
		const command = resolveEntryCommand(['node', '/app/app.ts'], {
			environment: { ECOPAGES_MODE: 'preview', ECOPAGES_PREVIEW_SERVE_ONLY: 'true' },
		});

		expect(command.serveOnly).toBe(true);
		expect(isProductionExport(command)).toBe(false);
	});

	it('throws on an unknown option only in strict mode', () => {
		expect(() => resolveEntryCommand(['node', '/app/app.ts', '--nope'], { environment: {} })).not.toThrow();
		expect(() =>
			resolveEntryCommand(['node', '/app/app.ts', '--nope'], { environment: {}, strict: true }),
		).toThrow();
	});
});

describe('readEntryMode', () => {
	it('reads no mode when no launcher set one, and fails on a value that names none', () => {
		expect(readEntryMode({})).toBeUndefined();
		expect(() => readEntryMode({ ECOPAGES_MODE: 'deploy' })).toThrow(/ECOPAGES_MODE/u);
	});
});
