/**
 * Returns the Page component of a loaded Page module, attaching a module-level `config` to it.
 *
 * @remarks
 * An MDX module exports its `config` beside the default component, and the component carries none. Attaching it
 * makes every Page one shape for the lifecycle. A TSX Page declares `config` on the component itself, and its
 * module exports none, so it is returned as it is.
 */
export function resolvePageComponent(
	module: Record<string, unknown>,
	normalizePageConfig?: (config: unknown) => void,
): unknown {
	const Page = module.default ?? module;
	if (module.config && Page && typeof Page === 'function') {
		Object.assign(Page, { config: module.config });
		normalizePageConfig?.(module.config);
	}
	return Page;
}
