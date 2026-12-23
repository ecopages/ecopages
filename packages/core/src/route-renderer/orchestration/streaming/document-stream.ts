import type { RenderLifetime } from './render-lifetime.ts';
import type { StreamedRender } from '../../../types/streamed-render.ts';

const STOPPED = Symbol('stopped');

/**
 * Sends a finished shell, then each late frame as its content settles, then the closing tags.
 *
 * @remarks
 * Frames are read as soon as they settle, whatever the client has read, so a slow connection never counts against the
 * render's time limit. Their `html` is sent as it is, so `frames` yields completed ones (see `mergeLateStreams`).
 * A stream whose client leaves fails with that reason, so middleware that still reads it does not wait forever.
 */
export function createDocumentStream(
	render: StreamedRender,
	options: { lifetime: RenderLifetime },
): ReadableStream<Uint8Array> {
	const { lifetime } = options;
	const encoder = new TextEncoder();
	const { opening, closing } = splitClosingTags(render.shell);

	const sendFrames = async (send: (html: string) => void): Promise<void> => {
		const frames = render.frames[Symbol.asyncIterator]();
		const stopped = lifetime.stopped.then((): typeof STOPPED => STOPPED);
		try {
			while (true) {
				const next = await Promise.race([frames.next(), stopped]);
				if (next === STOPPED) return;
				if (next.done) return;
				const { before, html, after } = next.value;
				send(`${before}${html}${after}`);
			}
		} catch (error) {
			lifetime.reportError(error);
		} finally {
			lifetime.finish();
			frames.return?.().catch(() => {});
		}
	};

	return new ReadableStream<Uint8Array>({
		start(controller) {
			const send = (html: string) => {
				if (html && !lifetime.abandoned) controller.enqueue(encoder.encode(html));
			};
			send(opening);
			void sendFrames(send).then(() => {
				if (lifetime.abandoned) {
					controller.error(lifetime.abandoned.reason);
					return;
				}
				send(closing);
				controller.close();
			});
		},
		cancel() {
			lifetime.disconnect();
		},
	});
}

/** A `</body>`, or text that may hold one without closing the document: a comment, a script or another raw text element. */
const BODY_END_OR_RAW_TEXT = /<!--[\s\S]*?-->|<(script|style|textarea|title)(?=[\s/>])[\s\S]*?<\/\1\s*>|<\/body\s*>/gi;

/** Late content has to land inside `<body>`, so the tags that close the document, and any comment after them, wait. */
function splitClosingTags(shell: string): { opening: string; closing: string } {
	const at = [...shell.matchAll(BODY_END_OR_RAW_TEXT)].findLast(([match]) => /^<\/body/i.test(match))?.index;
	return at === undefined
		? { opening: shell, closing: '' }
		: { opening: shell.slice(0, at), closing: shell.slice(at) };
}
