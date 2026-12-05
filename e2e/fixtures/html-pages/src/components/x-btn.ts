/** Records that a script importing this module ran; the e2e spec reads `data-e2e-loaded-by` on `<html>`. */
export function markLoaded(name: string): void {
	const root = document.documentElement;
	const loadedBy = root.getAttribute('data-e2e-loaded-by');
	root.setAttribute('data-e2e-loaded-by', loadedBy ? `${loadedBy} + ${name}` : name);
}

class XBtn extends HTMLElement {
	connectedCallback() {
		this.textContent = 'x-btn';
	}
}

customElements.define('x-btn', XBtn);
