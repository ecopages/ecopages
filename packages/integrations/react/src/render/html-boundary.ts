import { readTags } from '@ecopages/core/internal/server';

/**
 * Returns true when `html`, as React rendered it, has a `<body>` or `<html>` element at any depth.
 *
 * @remarks
 * Reads each start tag once, so the time grows with the length of `html`. Escaped text, attributes, comments and the
 * content of a script, style, `noscript` or `<template>` never match. Markup keeps no trace of who wrote it, which
 * leaves two limits: a `<body>` in raw markup (`dangerouslySetInnerHTML`) matches, although the browser drops that tag,
 * and one that JSX puts in a `<template>` does not.
 */
export function rendersDocumentElement(html: string): boolean {
	let templateDepth = 0;
	for (const { name } of readTags(html)) {
		if (templateDepth === 0 && (name === 'body' || name === 'html')) return true;
		if (name === '/template') templateDepth = Math.max(0, templateDepth - 1);
		if (name === 'template') templateDepth++;
	}
	return false;
}
