/** @jsxImportSource react */

const sheet = (css: string) => `data:text/css,${encodeURIComponent(css)}`;

const SHARED_SHEET = sheet('.shared { color: rgb(1, 2, 3); background-color: rgb(4, 5, 6) }');
const EARLY_SHEET = sheet('.shared { outline-color: rgb(10, 11, 12) }');

/** Two styles React hoists once however many boundaries hold them; the later precedence wins the background. */
export function SharedStyles() {
	return (
		<>
			<link rel="stylesheet" href={SHARED_SHEET} precedence="low" />
			<style href="shared" precedence="high">{`.shared { background-color: rgb(7, 8, 9) }`}</style>
		</>
	);
}

/** A stylesheet that is ready before the first boundary is sent, so React names it in the reveal of each. */
export function EarlySheet() {
	return <link rel="stylesheet" href={EARLY_SHEET} precedence="low" />;
}
