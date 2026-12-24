/** @jsxImportSource react */
import { createRoot } from 'react-dom/client';
import { ReactCounter } from '@/components/react-counter.react';

const mount = document.querySelector('[data-react-script-app]');
if (mount) {
	const root = createRoot(mount);
	root.render(<ReactCounter />);
	document.addEventListener('eco:before-swap', () => root.unmount(), { once: true });
}
