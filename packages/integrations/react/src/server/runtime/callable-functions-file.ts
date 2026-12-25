import type { IntegrationRuntimeContext } from '@ecopages/core/integration';
import { path } from '@ecopages/file-system/path';

/** A function a production app answers calls to, as the build lists it. */
export type CallableFunction = {
	id: string;
	name: string;
	/** `function` for `serverFunction()`, `refresh` for a server component with `refresh`. */
	kind: 'function' | 'refresh';
	/** The source key of the file. */
	file: string;
	/** Who may call it: the guards as its `middleware` names them, or `anyone`. */
	callers: 'anyone' | string[];
	/** Whether the build saw the guard. If not, `callers` is the whole list, and a start checks it before it listens. */
	checked: boolean;
	/** Whether the refresh of a part checks the props a caller asks for. */
	checksInput: boolean;
};

export type CallableFunctionsFile = { version: 1; functions: CallableFunction[] };

/** The list a production start reads, beside the server bundle. */
export const callableFunctionsPath = ({ absolutePaths }: IntegrationRuntimeContext['appConfig']): string =>
	path.join(path.dirname(absolutePaths.distDir), 'server', 'server-functions.json');
