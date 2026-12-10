import { colorSchemeBootScript, type ColorSchemeBootOptions } from '@ecopages/radiant-ui/helpers';

/**
 * The colour-scheme options the boot script and the theme toggle's controller share, so both read and write the
 * same storage key and markers: radiant-ui's defaults, the `.dark` and `.light` classes on `<html>`.
 */
export const DOCS_COLOR_SCHEME_OPTIONS: ColorSchemeBootOptions = {};

/** The inline script that applies the saved colour scheme before first paint. */
export const DOCS_COLOR_SCHEME_BOOT_SCRIPT: string = colorSchemeBootScript(DOCS_COLOR_SCHEME_OPTIONS);
