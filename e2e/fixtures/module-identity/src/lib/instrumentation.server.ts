import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Test instrumentation, kept outside every module it observes: a module that loads twice must not be able to hide
 * it, so evaluations go to a log file of this process, and a class is identified by an id stored on itself.
 *
 * The log lives in `ECOPAGES_EVALUATION_LOG_DIR`, or the working directory: a test that runs the app in its own
 * process runs it from a temporary copy of the app, which the test removes, and a test that loads the app in its
 * own process points the variable at its temporary directory, so no log outlives its test. The file is named by the
 * process and its `performance.timeOrigin`, so a later process that the system gives a reused id, as Windows does
 * within seconds, never reads an earlier process's log.
 */
const evaluationLog = join(
	process.env.ECOPAGES_EVALUATION_LOG_DIR ?? process.cwd(),
	`.eco-module-identity-evaluations-${process.pid}-${performance.timeOrigin}.log`,
);

/** Records one evaluation of the module named `name`. */
export function recordEvaluation(name: string): void {
	appendFileSync(evaluationLog, `${name}\n`);
}

/** How often this process evaluated the module named `name`. */
export function countEvaluations(name: string): number {
	if (!existsSync(evaluationLog)) return 0;
	return readFileSync(evaluationLog, 'utf8')
		.split('\n')
		.filter((line) => line === name).length;
}

const CLASS_ID = '__ecopagesFixtureClassId';

/** An id minted for `value` the first time it is asked for, so two copies of a class report two ids. */
export function classId(value: object): string {
	const existing: unknown = Reflect.get(value, CLASS_ID);
	if (typeof existing === 'string') return existing;
	const id = randomUUID();
	Reflect.set(value, CLASS_ID, id);
	return id;
}
