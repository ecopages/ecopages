/**
 * The content mapper TypeScript 7 runs to type an app's CSS Modules, named by `typescript.contentMapper` in the
 * manifest of `@ecopages/core`.
 *
 * @remarks
 * TypeScript runs one such process, in the package's folder, for every project, and speaks JSON-RPC with it over
 * stdin and stdout. Each project gets a process of its own (`project.ts`), in the project's folder and with no
 * stdout, so an `eco.config.ts` that reads `process.cwd()` or logs works as in `ecopages build`. TypeScript closes
 * and reopens a project when a watched file changes, and the new process loads the config again.
 *
 * This process must answer `initialize` within five seconds, so it loads neither the config nor the build.
 *
 * @module
 */
import { type ChildProcess, fork } from 'node:child_process';
import { path } from '@ecopages/file-system/path';
import type { OpenProjectResult, ProjectRequest, ProjectResponse, TransformResult } from './protocol.ts';

type RpcRequest = { id?: number | string; method: string; params: Record<string, string> };

/** The process of one open project. */
class Project {
	private readonly child: ChildProcess;
	private readonly pending = new Map<number, PromiseWithResolvers<OpenProjectResult | TransformResult>>();
	private nextId = 0;

	constructor(configFileName: string) {
		const self = path.fromFileUrl(import.meta.url);
		this.child = fork(path.join(path.dirname(self), `project${path.extname(self)}`), {
			cwd: path.dirname(configFileName),
			execArgv: [],
			stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
		});
		this.child.on('message', (response: ProjectResponse) => {
			const request = this.pending.get(response.id);
			this.pending.delete(response.id);
			if ('error' in response) request?.reject(new Error(response.error));
			else request?.resolve(response.result);
		});
		this.child.on('error', (error) => this.fail(error));
		this.child.on('exit', () => this.fail(new Error('The process of the project ended.')));
	}

	open(): Promise<OpenProjectResult> {
		return this.request((id) => ({ id, method: 'openProject' })) as Promise<OpenProjectResult>;
	}

	transform(fileName: string, content: string): Promise<TransformResult> {
		return this.request((id) => ({ id, method: 'transform', fileName, content })) as Promise<TransformResult>;
	}

	close(): void {
		if (this.child.connected) this.child.disconnect();
	}

	private request(create: (id: number) => ProjectRequest): Promise<OpenProjectResult | TransformResult> {
		const request = Promise.withResolvers<OpenProjectResult | TransformResult>();
		const id = this.nextId++;
		this.pending.set(id, request);
		this.child.send(create(id), (error) => {
			if (error) this.fail(error);
		});
		return request.promise;
	}

	private fail(error: Error): void {
		for (const request of this.pending.values()) request.reject(error);
		this.pending.clear();
	}
}

const projects = new Map<string, Project>();

/** The files each config read the last time it loaded, so an edit to one of them reopens a project whose config broke. */
const configFiles = new Map<string, string[]>();

async function openProject(configFileName: string, projectHandle: string): Promise<OpenProjectResult> {
	const project = new Project(configFileName);
	projects.set(projectHandle, project);
	const result = await project.open();
	const watchedFiles = result.optionDiagnostics.length
		? [...new Set([...result.watchedFiles, ...(configFiles.get(configFileName) ?? [])])]
		: result.watchedFiles;
	configFiles.set(configFileName, watchedFiles);
	return { ...result, watchedFiles };
}

async function handle({ method, params }: RpcRequest): Promise<unknown> {
	switch (method) {
		case 'initialize':
			return { positionEncoding: 'utf-16', diagnosticSource: 'ecopages' };
		case 'openProject':
			return openProject(params.configFileName!, params.projectHandle!);
		case 'transform': {
			const project = projects.get(params.projectHandle!);
			if (!project) throw new Error(`Project ${params.projectHandle} is not open.`);
			return project.transform(params.fileName!, params.content!);
		}
		case 'closeProject':
			projects.get(params.projectHandle!)?.close();
			projects.delete(params.projectHandle!);
			return null;
		default:
			throw new Error(`Unknown method ${method}.`);
	}
}

function respond(message: Record<string, unknown>): void {
	const body = JSON.stringify({ jsonrpc: '2.0', ...message });
	process.stdout.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
}

let buffered = Buffer.alloc(0);

process.stdin.on('data', (chunk: Buffer) => {
	buffered = Buffer.concat([buffered, chunk]);
	for (;;) {
		const headerEnd = buffered.indexOf('\r\n\r\n');
		if (headerEnd === -1) return;
		const length = Number(/content-length: *(\d+)/iu.exec(buffered.toString('latin1', 0, headerEnd))?.[1]);
		const bodyStart = headerEnd + 4;
		if (buffered.length < bodyStart + length) return;
		const request = JSON.parse(buffered.toString('utf8', bodyStart, bodyStart + length)) as RpcRequest;
		buffered = buffered.subarray(bodyStart + length);
		if (request.id === undefined) continue;
		handle(request).then(
			(result) => respond({ id: request.id, result }),
			(error: Error) => respond({ id: request.id, error: { code: -32603, message: error.message } }),
		);
	}
});
process.stdin.on('end', () => {
	for (const project of projects.values()) project.close();
});
