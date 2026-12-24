/** A file imported as text by the browser tests, as Vite serves a `?raw` import. */
declare module '*?raw' {
	const content: string;
	export default content;
}

/** A stylesheet a browser test loads for its effect, with its `@import`s resolved by Vite. */
declare module '*.css';
