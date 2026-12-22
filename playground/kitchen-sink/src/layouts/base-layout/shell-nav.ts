export {};

/**
 * The layouts keep the menu as the server sent it, which names no current page, so the browser marks it: on load and
 * after each navigation of either router.
 */
let markedPath: string | undefined;

const toPath = (pathname: string) => pathname.replace(/\/+$/, '') || '/';

function markCurrentPage(): void {
	const path = toPath(window.location.pathname);

	for (const link of document.querySelectorAll<HTMLAnchorElement>('.shell-nav a')) {
		if (toPath(link.pathname) === path) link.setAttribute('aria-current', 'page');
		else link.removeAttribute('aria-current');
	}

	if (markedPath !== undefined && markedPath !== path) {
		document.querySelector('.shell-menu')?.removeAttribute('open');
	}
	markedPath = path;
}

/**
 * A swap can replace the menu, which scrolls on its own, so its position is carried across. Without this the menu
 * jumps to the top on a navigation between Kita Pages and from a React Page to a Kita Page.
 */
let menuScrollTop: number | undefined;

const menu = () => document.querySelector('.shell-nav');

document.addEventListener('eco:before-swap', () => {
	menuScrollTop = menu()?.scrollTop;
});
document.addEventListener('eco:after-swap', () => {
	const current = menu();
	if (current && menuScrollTop !== undefined) current.scrollTop = menuScrollTop;
	markCurrentPage();
});
document.addEventListener('eco:page-load', markCurrentPage);
markCurrentPage();
