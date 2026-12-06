/**
 * Counts module evaluations through a log file of this thread, which every instance of a module appends to, so a
 * second instance cannot hide.
 *
 * @remarks
 * Page scripts import the modules that record here, and the browser build rejects Node builtins, so `node:fs` comes
 * from `process.getBuiltinModule` rather than an import; the browser, which has no `process`, records nothing. The
 * log is per thread as well as per process, because the Lit static-render worker is a thread with its own modules.
 *
 * The log lives in `ECOPAGES_EVALUATION_LOG_DIR`, or the working directory: a test that runs the app in its own
 * process runs it from a temporary copy of the app, which the test removes, and a test that loads the app in its
 * own process points the variable at its temporary directory, so no log outlives its test.
 *
 * The file is named by the process, the thread and the thread's `performance.timeOrigin`: every instance of a module
 * in one thread reads the same origin, while a later process that the system gives a reused id, as Windows does
 * within seconds, has its own, so it never reads an earlier process's log.
 */
function evaluationLog(): { fs: typeof import('node:fs'); file: string } | undefined {
	if (typeof process === 'undefined') return undefined;
	const { threadId } = process.getBuiltinModule('node:worker_threads');
	return {
		fs: process.getBuiltinModule('node:fs'),
		file: `${process.env.ECOPAGES_EVALUATION_LOG_DIR ?? process.cwd()}/.eco-production-server-modules-${process.pid}-${threadId}-${performance.timeOrigin}.log`,
	};
}

/** Records one evaluation of the module named `name`. */
export function recordEvaluation(name: string): void {
	const log = evaluationLog();
	log?.fs.appendFileSync(log.file, `${name}\n`);
}

/** How often this thread evaluated the module named `name`; always 0 in the browser. */
export function countEvaluations(name: string): number {
	const log = evaluationLog();
	if (!log?.fs.existsSync(log.file)) return 0;
	return log.fs
		.readFileSync(log.file, 'utf8')
		.split('\n')
		.filter((line) => line === name).length;
}

/** Forgets the evaluations of this thread, for a test that loads a fresh copy of the app in the same process. */
export function clearEvaluations(): void {
	const log = evaluationLog();
	log?.fs.rmSync(log.file, { force: true });
}
