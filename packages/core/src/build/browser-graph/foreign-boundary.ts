/** The Integration that hydrates, and the browser module its foreign boundaries come from. */
export type ForeignBoundary = {
	/** The Integration whose browser modules get the boundaries. */
	integration: string;
	/**
	 * Specifier of the browser module that makes them.
	 *
	 * @remarks
	 * It exports three functions. `foreignBoundaryReference(identity)` returns the boundary of the Component that a
	 * `ComponentIdentity` names, the same one for each call. `foreignBoundary(value)` returns the boundary of an Eco
	 * Component another Integration owns, and any other value unchanged. `foreignBoundaryNamespace(namespace)` returns
	 * a module namespace whose members went through `foreignBoundary`.
	 */
	module: string;
};

/**
 * An Integration's name as a query value and a specifier scheme can hold it.
 *
 * @remarks
 * Letters, digits and `-` stay as they are, and any other character, `_` included, becomes its code point between
 * two `_`, so two names never share one: `@foo/bar-baz` is `_40_foo_2f_bar-baz`.
 */
function toSpecifierName(integration: string): string {
	return integration.replace(/[^A-Za-z0-9-]/gu, (char) => `_${char.codePointAt(0)!.toString(16)}_`);
}

/**
 * The `eco-variant` of a module that an Integration's browser graph compiles for itself, because another graph uses
 * the module too and must not get its boundaries.
 */
export function foreignBoundaryVariant(integration: string): string {
	return `${toSpecifierName(integration)}-boundary`;
}

/** The specifier scheme of an Integration's stub modules; the rest is the foreign file, relative to the app root. */
export function foreignStubScheme(integration: string): string {
	return `ecopages-${toSpecifierName(integration)}-foreign-stub:`;
}
