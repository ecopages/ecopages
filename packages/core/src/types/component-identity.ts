/** Stable attribution for a Component created by an Integration-owned module. */
export type ComponentIdentity = {
	id: string;
	/**
	 * Source key of the declaring module (`src/components/x.tsx`, or `package:<name>@<version>/<path>` outside the
	 * app root), as the component meta transform writes it.
	 *
	 * @remarks
	 * Consumers resolve it through the app runtime's `SourceKeys`, so an emitted module names no path of the machine
	 * that built it. An identity created at runtime without a key may hold an absolute path, which is keyed from
	 * disk.
	 */
	file: string;
	integration: string;
};
