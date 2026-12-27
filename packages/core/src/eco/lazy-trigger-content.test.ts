import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { appLogger } from '../global/app-logger.ts';
import { setResolvedLazyTriggers } from './component-internal-state.ts';
import { runWithComponentRenderContext, type WrapContent } from './component-render-context.ts';
import { eco } from './eco.ts';
import { TRIGGER_ROOT_TAG } from './lazy-trigger-root.ts';

function lazy(render: () => unknown) {
	const component = eco.component<object, unknown>({
		integration: 'test',
		identity: { id: 'lazy', file: 'src/lazy.tsx', integration: 'test' },
		render,
	});
	setResolvedLazyTriggers(component.config!, [{ triggerId: 't', rules: [] }]);
	return component;
}

const run = async (render: () => unknown, wrapContent?: WrapContent) =>
	(await runWithComponentRenderContext({ currentIntegration: 'test', wrapContent }, async () => lazy(render)({})))
		.value;

describe('the output of a Component with a lazy script', () => {
	it.each([null, undefined, false, true, ''])('stays %s', async (output) => {
		const wrapContent = vi.fn();

		expect(await run(() => output, wrapContent)).toBe(output);
		expect(wrapContent).not.toHaveBeenCalled();
	});

	it('is wrapped by the Integration when core cannot read it, also once a promise settled', async () => {
		const element = { type: 'section' };
		const wrapContent = vi.fn<WrapContent>((content) => ({ around: content }));

		expect(await run(() => element, wrapContent)).toEqual({ around: element });
		expect(await run(async () => element, wrapContent)).toEqual({ around: element });
		expect(wrapContent).toHaveBeenCalledWith(element, {
			tag: TRIGGER_ROOT_TAG,
			attributes: { 'data-eco-trigger': 't', 'data-eco-file': 'src%2Flazy.tsx' },
		});
	});

	it('is text, not markup, when it is a string and the Integration wraps content', async () => {
		const wrapContent = vi.fn<WrapContent>((content) => ({ around: content }));

		expect(await run(() => '<b>', wrapContent)).toEqual({ around: '<b>' });
	});

	it('stays as it is, with a warning that names the file, when the Integration has no form that holds the trigger', async () => {
		const warn = vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);
		onTestFinished(() => warn.mockRestore());

		expect(
			await run(
				() => 'text',
				(content) => content,
			),
		).toBe('text');
		expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/src\/lazy\.tsx .*Put an element around/));
	});

	it('fails with the file of the Component when nothing can read it', async () => {
		await expect(run(() => ({ type: 'section' }))).rejects.toThrow(/src\/lazy\.tsx .*\[object Object\]/);
	});
});
