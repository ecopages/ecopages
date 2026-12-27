/** The characters a module variant is made of, so it needs no encoding in a specifier or a URL. */
const VARIANT = /[?&]eco-variant=([\w-]+)/;

/**
 * Names one compiled form of the module `id`: a file that two browser graphs need compiled differently has an id for
 * each form.
 */
export function withModuleVariant(id: string, variant: string | undefined): string {
	return variant === undefined ? id : `${id}?eco-variant=${variant}`;
}

/** The file that the module `id` is a compiled form of: `id` without its variant. */
export function moduleVariantFile(id: string): string {
	return id.replace(/\?eco-variant=[\w-]+$/, '');
}

/** The variant that a module id, a specifier or a URL names. */
export function readModuleVariant(id: string): string | undefined {
	return VARIANT.exec(id)?.[1];
}
