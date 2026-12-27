declare namespace JSX {
	interface IntrinsicElements {
		'x-counter': HtmlTag;
		'x-shadow-counter': HtmlTag;
	}

	/** `@kitajs/html` does not type the attribute that makes a `<template>` a declarative shadow root. */
	interface HtmlTag {
		shadowrootmode?: 'open' | 'closed';
	}
}
