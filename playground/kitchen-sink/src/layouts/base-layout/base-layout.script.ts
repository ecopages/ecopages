import { createRouter } from '@ecopages/browser-router/client';
import './shell-nav';

const BASE_LAYOUT_SCRIPT_MARKER = 'BASE_LAYOUT_SCRIPT_BASELINE';
document.documentElement.dataset.baseLayoutScript = BASE_LAYOUT_SCRIPT_MARKER;

createRouter({
	viewTransitions: true,
});
