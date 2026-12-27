import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import {
	shouldLogPageFailure,
	type LateFrame,
	type RenderDelivery,
	type StreamedRender,
} from '@ecopages/core/integration';
import type { ReactNode } from 'react';
import { ReactRenderError } from './errors.ts';
import { assertDocumentIsRoot } from './trigger-root-checks.ts';
import type { ReactRuntimeModules } from './react-runtime.ts';
import { onRenderAbort, runWithRenderSignal } from './render-signal.ts';
import { getThrownError } from './thrown-errors.ts';

export type ReactStreamOptions = Pick<RenderDelivery, 'renderId' | 'nonce' | 'signal'> & {
	/** Whether the tree renders the `<html>` element. */
	isDocument?: boolean;
	/**
	 * Receives the error of each boundary that failed after the shell was ready, or while it became ready.
	 *
	 * @param isLogged - Whether a server component threw it, whose own render logged it.
	 */
	onError: (error: unknown, isLogged: boolean) => void;
};

/**
 * Marks the end of a shell: the element around a tree, or the content of the script at the end of a document. It is
 * random, so content cannot guess it.
 *
 * @remarks One for the whole process, because React DOM never forgets the name of an element it has rendered. In
 * development, the component stacks React sends to the browser do show it.
 */
const SHELL_MARK = `eco-stream-${randomUUID()}`;
const DOCTYPE = '<!DOCTYPE html>';
const DOCUMENT_END = /(?:<\/body>)?<\/html>$/;

/**
 * The rest of an inline script, up to its end tag.
 *
 * @remarks
 * The patterns write the end tag as `<\/script>`: the compiler turns a tagged template that holds the plain tag into
 * a call to a helper package, which the server graph of an app does not have.
 */
const IN_SCRIPT = String.raw`(?:(?!<\/script>)[\s\S])*`;

/**
 * The rest of an inline script React wrote.
 *
 * @remarks
 * React escapes the tag inside its own scripts, so an opening tag in between shows that the first one is raw text,
 * such as `content: "<script>"` in a stylesheet.
 */
const IN_REACT_SCRIPT = String.raw`(?:(?!<\/?script)[\s\S])*`;

/** The opening tag of a style React hoisted, up to its precedence. */
const HOISTED_STYLE = String.raw`<style(?: nonce="[^"]*")? media="not all" data-precedence="`;

/** A style React hoisted. Its text may show a plain `<style>`, which React leaves as it is. */
const WHOLE_HOISTED_STYLE = String.raw`${HOISTED_STYLE}[^"]*" data-href="[^"]*">(?:(?!<\/style>|${HOISTED_STYLE})[\s\S])*<\/style>`;

/** The scripts a batch starts with, which React wrote: content only starts inside the element of its segment. */
const LEADING_SCRIPTS = new RegExp(String.raw`^(?:<script[^>]*>${IN_SCRIPT}<\/script>)+`);

/**
 * Finds React's instructions in the output of one render.
 *
 * @remarks
 * An instruction is an inline script that calls a `$R` function with the id of a boundary (`B:`) or segment (`S:`)
 * of this render, so text that shows one, whose quotes React escapes, is never taken for it. `leftover` finds any
 * inline script that names such an id, except as the id of an element behind raw text that looks like a script. Only
 * React writes such ids: `useId` values have another shape. `element` finds
 * the boundaries, placeholders (`P:`) and segments in markup, `segment` the start of the element around a segment.
 * `styles` finds what React hoists behind a segment: such a run of tags ends the markup or meets the next segment,
 * while a tag inside a segment is followed by the end of that segment.
 */
function createInstructionPatterns(renderId: string) {
	const segment = String.raw`<(?:div|svg|math|table)[^<>]*(?:><(?:tbody|tr|colgroup))? id="${renderId}S:[0-9a-f]+">`;
	return {
		segment: new RegExp(segment),
		styles: new RegExp(String.raw`(?:${WHOLE_HOISTED_STYLE})+(?=$|${segment})`, 'g'),
		instruction: new RegExp(
			String.raw`(<script(?: nonce="[^"]*")?>)(${IN_REACT_SCRIPT}?)\$R[A-Z]\("${renderId}[BS]:[0-9a-f]+"${IN_REACT_SCRIPT}<\/script>`,
			'g',
		),
		leftover: new RegExp(
			String.raw`<script(?: nonce="[^"]*")?>${IN_REACT_SCRIPT}(?<! id=)["']${renderId}[BPS]:[0-9a-f]+["']`,
		),
		element: new RegExp(String.raw` id="${renderId}([BPS]:[0-9a-f]+)"`, 'g'),
		argument: new RegExp(String.raw`"${renderId}([BPS]:[0-9a-f]+)"`, 'g'),
	};
}

/**
 * Keeps React's instructions valid after core dropped a frame.
 *
 * @remarks
 * React writes each function, hoisted script and shared style once, in the frame that needs it first, and may send a
 * boundary in several segments. An instruction whose segment or placeholder is missing throws in the browser, or reveals a
 * boundary with a hole in it. So a boundary with a lost part keeps its fallback, and what other frames need is sent
 * on its own.
 */
class LostContent {
	private readonly renderId: string;
	private readonly patterns: ReturnType<typeof createInstructionPatterns>;
	private readonly ids = new Set<string>();
	/** The segment each placeholder is in. */
	private readonly segmentOf = new Map<string, string>();
	/** The placeholder each segment fills. */
	private readonly placeholderOf = new Map<string, string>();

	constructor(renderId: string, patterns: ReturnType<typeof createInstructionPatterns>) {
		this.renderId = renderId;
		this.patterns = patterns;
	}

	/** Yields `frame`, or what later frames need from it when it, or something it depends on, is lost. */
	*track(frame: LateFrame): Generator<LateFrame> {
		const targets = Array.from(frame.after.matchAll(this.patterns.argument), ([, id]) => id!);
		this.link(frame.html, targets);
		let dropped = targets.some((id) => this.ids.has(id));
		if (!dropped) yield { ...frame, onDropped: () => (dropped = true) };
		if (!dropped) return;
		for (const [, id] of frame.html.matchAll(this.patterns.element)) this.lose(id!);
		for (const id of targets) this.lose(id);
		const shared = `${frame.before}${this.readHoisted(frame.html)}${this.readShared(frame.after)}`;
		if (shared) yield { before: shared, html: '', after: '' };
	}

	private link(html: string, [target, placeholder]: string[]): void {
		if (target && placeholder?.startsWith('P:')) this.placeholderOf.set(target, placeholder);
		let segment = '';
		for (const [, id] of html.matchAll(this.patterns.element)) {
			if (id!.startsWith('S:')) segment = id!;
			else if (id!.startsWith('P:')) this.segmentOf.set(id!, segment);
		}
	}

	/** Loses the segments around a lost one too, up to the root segment of its boundary. */
	private lose(id: string): void {
		if (this.ids.has(id)) return;
		this.ids.add(id);
		const around = this.placeholderOf.get(id) ?? this.segmentOf.get(id);
		if (around) this.lose(around);
	}

	/** What React hoisted out of the content: all before the first segment, and the styles behind each one. */
	private readHoisted(html: string): string {
		const start = html.search(this.patterns.segment);
		if (start < 0) return html;
		return `${html.slice(0, start)}${(html.slice(start).match(this.patterns.styles) ?? []).join('')}`;
	}

	/**
	 * The part of an instruction that does not concern its own boundary, as a script of its own.
	 *
	 * @remarks
	 * That is the functions it defines and, for `$RR`, its styles. `$RR` puts the hoisted styles in place by their
	 * precedence and adds its stylesheets, then reveals. So it still runs, for a boundary that does not exist and an
	 * empty segment, which it removes; React before 19.2 throws without a segment.
	 */
	private readShared(instruction: string): string {
		const [, open = '', definitions = ''] = [...instruction.matchAll(this.patterns.instruction)][0] ?? [];
		const call = instruction.slice(open.length + definitions.length);
		if (!call.startsWith('$RR(')) return definitions ? `${open}${definitions}</script>` : '';
		const [boundary, segment] = [`${this.renderId}B:none`, `${this.renderId}S:none`];
		const styles = call.replace(/^\$RR\("[^"]*","[^"]*"/, () => `$RR("${boundary}","${segment}"`);
		return `<div hidden id="${segment}"></div>${open}${definitions}${styles}`;
	}
}

/**
 * Turns the bytes React writes into a shell and late frames.
 *
 * @remarks
 * React flushes when it has nothing more to write for now, so each flush ends a batch of whole boundaries. Output
 * that was never flushed is sent when React ends it. The buffer has no limit, since core reads the frames at the
 * pace of the client and React would otherwise wait for a `drain` in the middle of a batch.
 */
class ReactOutput extends Writable {
	private readonly decoder = new TextDecoder();
	private readonly patterns: ReturnType<typeof createInstructionPatterns>;
	private readonly reactVersion: string;
	private readonly ready: LateFrame[] = [];
	private readonly lost: LostContent;
	private text = '';
	private shellTaken = false;
	private ended = false;
	private failure?: { error: unknown };
	private change = Promise.withResolvers<void>();

	private readonly isDocument: boolean;

	constructor(renderId: string, reactVersion: string, isDocument: boolean) {
		super({ highWaterMark: Number.MAX_SAFE_INTEGER });
		this.isDocument = isDocument;
		this.patterns = createInstructionPatterns(renderId);
		this.lost = new LostContent(renderId, this.patterns);
		this.reactVersion = reactVersion;
	}

	override _write(chunk: Uint8Array, _encoding: BufferEncoding, callback: (error?: Error | null) => void): void {
		this.text += this.decoder.decode(chunk, { stream: true });
		callback();
	}

	override _final(callback: (error?: Error | null) => void): void {
		this.text += this.decoder.decode();
		this.flush();
		callback();
		this.close();
	}

	override _destroy(error: Error | null, callback: (error?: Error | null) => void): void {
		if (error) this.failure ??= { error };
		callback();
		this.close();
	}

	/** React calls it, when it exists, after it wrote what is ready. */
	flush(): void {
		if (!this.shellTaken || this.text === '') return;
		const batch = this.text;
		this.text = '';
		try {
			this.ready.push(...this.splitBatch(this.isDocument ? batch.replace(DOCUMENT_END, '') : batch));
		} catch (error) {
			this.failure ??= { error };
		}
		this.notify();
	}

	/**
	 * Takes the markup React wrote once the shell was ready.
	 *
	 * @remarks
	 * The mark says where the shell ends, so no script is told by its text. What React writes behind it goes to the
	 * first frame. The end of a document stays in the shell, so core can place late content before it.
	 */
	takeShell(): string {
		const written = this.text;
		this.text = '';
		this.shellTaken = true;
		if (this.isDocument && !written.startsWith(DOCTYPE)) {
			assertDocumentIsRoot(written);
			throw new ReactRenderError(
				'The Html template of a streamed Page must render <html> outside every Suspense boundary.',
			);
		}
		const { shell, rest } = this.isDocument ? this.cutDocument(written) : this.unwrapTree(written);
		this.ready.push(...this.splitBatch(rest));
		return shell;
	}

	private unwrapTree(written: string): { shell: string; rest: string } {
		const [before, inside] = this.cutAt(written, `<${SHELL_MARK}>`);
		const [content, rest] = this.cutAt(inside, `</${SHELL_MARK}>`);
		return { shell: `${before}${content}`, rest };
	}

	/** React's own scripts before the mark stay where React wrote them, at the end of the body. */
	private cutDocument(written: string): { shell: string; rest: string } {
		const [marked, rest] = this.cutAt(written, `>${SHELL_MARK}</script>`);
		const shell = marked.slice(DOCTYPE.length, marked.lastIndexOf('<script'));
		return { shell: `${shell}</body></html>`, rest: rest.replace(DOCUMENT_END, '') };
	}

	private cutAt(text: string, mark: string): [before: string, after: string] {
		const index = text.indexOf(mark);
		if (index < 0) {
			throw new ReactRenderError(
				`React ${this.reactVersion} wrote a shell whose end @ecopages/react cannot find. Remove "stream: true" from the Page, or use a version of React this version of @ecopages/react supports.`,
			);
		}
		return [text.slice(0, index), text.slice(index + mark.length)];
	}

	async *readFrames(): AsyncGenerator<LateFrame> {
		while (true) {
			const frame = this.ready.shift();
			if (frame) {
				yield* this.lost.track(frame);
				continue;
			}
			if (this.failure) throw this.failure.error;
			if (this.ended) return;
			await this.change.promise;
		}
	}

	/**
	 * Cuts a batch after each instruction, so core completes the markup it reveals without React's scripts in it.
	 *
	 * @throws When a script that names a boundary of this render is left in the markup.
	 */
	private splitBatch(batch: string): LateFrame[] {
		const frames: LateFrame[] = [];
		const add = (content: string, after: string) => {
			this.assertNoInstruction(content);
			const before = LEADING_SCRIPTS.exec(content)?.[0] ?? '';
			if (content || after) frames.push({ before, html: content.slice(before.length), after });
		};
		let start = 0;
		for (const { 0: script, index } of batch.matchAll(this.patterns.instruction)) {
			add(batch.slice(start, index), script);
			start = index + script.length;
		}
		add(batch.slice(start), '');
		return frames;
	}

	private assertNoInstruction(html: string): void {
		if (!this.patterns.leftover.test(html)) return;
		throw new ReactRenderError(
			`React ${this.reactVersion} streams late content with an instruction @ecopages/react does not know. Remove "stream: true" from the Page, or use a version of React this version of @ecopages/react supports.`,
		);
	}

	private close(): void {
		this.ended = true;
		this.notify();
	}

	private notify(): void {
		this.change.resolve();
		this.change = Promise.withResolvers<void>();
	}
}

/**
 * Renders a React tree to its shell and the content of each Suspense boundary as it becomes ready.
 *
 * @remarks
 * - Errors before the shell is ready are held back, since React reports the error that fails the shell too, and that
 *   one rejects the render instead. An error of a server component is the one it threw. Once the shell failed, a
 *   redirect or a 404 beside that error is not reported, nor an error of a server component, which its own render logged.
 *   A redirect or a 404 of a server component counts as not logged, since its render only gave its digest as information.
 * - A tree that is no document renders in a wrapper element, which the shell leaves out. React cannot tell whether a
 *   boundary with no element around it holds `<html>`, so without one it writes nothing until that boundary is ready.
 *   `useId` does not count elements, so the ids stay those of the tree alone. Nothing can go around a document, so
 *   an inline script React writes behind its body content marks the end of its shell, and the shell leaves it out.
 * - A render that starts after the time limit, such as the Html template around a Page that used it up, still sends
 *   what needs no waiting, so its abort comes after React's first pass.
 * - An unbounded `progressiveChunkSize` keeps large ready content in the shell, as in a finished render.
 * - `renderId` prefixes React's ids, and the ids of `useId`, so several React trees can share a document. The browser
 *   has to hydrate with the same prefix.
 */
export function streamReactHtml(
	runtime: ReactRuntimeModules,
	element: ReactNode,
	{ renderId, nonce, signal, onError, isDocument = false }: ReactStreamOptions,
): Promise<StreamedRender> {
	const tree = isDocument ? element : runtime.react.createElement(SHELL_MARK, null, element);
	return new Promise((resolve, reject) => {
		const output = new ReactOutput(renderId, runtime.react.version, isDocument);
		let heldErrors: unknown[] | undefined = [];
		let rejection: { error: unknown } | undefined;
		const report = (error: unknown) => {
			const thrown = getThrownError(signal, error);
			const isLogged = thrown !== error;
			const isKnown = rejection && (error === rejection.error || isLogged || !shouldLogPageFailure(error));
			if (!isKnown) onError(thrown, isLogged && shouldLogPageFailure(thrown));
		};
		const releaseErrors = () => {
			const errors = heldErrors ?? [];
			heldErrors = undefined;
			errors.forEach(report);
		};
		const options: Parameters<typeof runtime.reactDomServerNode.renderToPipeableStream>[1] = {
			identifierPrefix: renderId,
			nonce,
			bootstrapScriptContent: isDocument ? SHELL_MARK : undefined,
			progressiveChunkSize: Number.POSITIVE_INFINITY,
			onShellReady() {
				try {
					pipe(output);
					const shell = output.takeShell();
					releaseErrors();
					resolve({ shell, frames: output.readFrames() });
				} catch (error) {
					reject(error);
					abort(error);
				}
			},
			onShellError(error) {
				rejection = { error };
				releaseErrors();
				reject(getThrownError(signal, error));
			},
			onError(error) {
				if (heldErrors) heldErrors.push(error);
				else report(error);
			},
		};
		const { pipe, abort } = runWithRenderSignal(signal, () => {
			const render = runtime.reactDomServerNode.renderToPipeableStream(tree, options);
			const stop = () => render.abort(signal.reason);
			if (signal.aborted) setImmediate(stop);
			else onRenderAbort(signal, stop);
			return render;
		});
	});
}
