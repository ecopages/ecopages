declare module 'lit/static-html.js' {
	export const html: (strings: TemplateStringsArray, ...values: unknown[]) => unknown;
	export const unsafeStatic: (value: string) => unknown;
}
