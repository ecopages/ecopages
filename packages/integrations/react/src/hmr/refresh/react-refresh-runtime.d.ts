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

	/** The components that are versions of one another, by module and name. */
	type Family = { current: unknown };

	const runtime: {
		injectIntoGlobalHook(globalObject: Window): void;
		register(type: unknown, id: string): void;
		createSignatureFunctionForTransform(): SignatureFunction;
		setSignature(type: unknown, key: string, forceReset?: boolean, getCustomHooks?: () => unknown[]): void;
		getFamilyByType(type: unknown): Family | undefined;
		performReactRefresh(): { updatedFamilies: Set<Family>; staleFamilies: Set<Family> } | null;
		isLikelyComponentType(value: unknown): boolean;
		/** How many roots React Refresh has seen mount and not yet unmount or fail. */
		_getMountedRootCount(): number;
	};

	export default runtime;
}
