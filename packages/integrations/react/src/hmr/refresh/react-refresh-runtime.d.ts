/**
 * The part of `react-refresh/runtime` Ecopages calls; the package ships no types.
 *
 * @remarks
 * The package is CommonJS, so its exports are the default export of the module.
 */
declare module 'react-refresh/runtime' {
	type SignatureFunction = (
		type?: unknown,
		key?: string,
		forceReset?: boolean,
		getCustomHooks?: () => unknown[],
	) => unknown;

	const runtime: {
		injectIntoGlobalHook(globalObject: Window): void;
		register(type: unknown, id: string): void;
		createSignatureFunctionForTransform(): SignatureFunction;
		performReactRefresh(): unknown;
		isLikelyComponentType(value: unknown): boolean;
	};

	export default runtime;
}
