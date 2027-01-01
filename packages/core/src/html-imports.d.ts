/**
 * An HTML Page's default export, the view `ctx.render()` and `ctx.renderPartial()` take. It has no props.
 */
declare module '*.html' {
	const page: import('@ecopages/core').EcoComponent<Record<string, never>>;
	export default page;
}
