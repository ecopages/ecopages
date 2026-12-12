import { copyFontAssets } from '@ecopages/docs-kit/fonts';

/**
 * The docs type: IBM Plex from Fontsource, latin subset. `src/styles/fonts.css` declares the matching `@font-face`
 * rules against `/assets/fonts/`.
 */
await copyFontAssets({
	faces: [
		{ pkg: '@fontsource/ibm-plex-sans', family: 'ibm-plex-sans', weights: [400, 500, 600, 700] },
		{ pkg: '@fontsource/ibm-plex-mono', family: 'ibm-plex-mono', weights: [400, 500, 600] },
	],
	destination: `${import.meta.dirname}/../src/public/assets/fonts`,
	resolveFrom: import.meta.url,
});
