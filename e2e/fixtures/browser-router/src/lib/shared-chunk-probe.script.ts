import { registerRerunScript } from '@ecopages/core/client';

const marker = document.documentElement;
const initCount = Number(marker.getAttribute('data-shared-chunk-init')) + 1;
marker.setAttribute('data-shared-chunk-init', String(initCount));
marker.setAttribute('data-shared-chunk-rerun', '0');
marker.setAttribute('data-shared-chunk-pathname', location.pathname);

let rerunCount = 0;
registerRerunScript('shared-chunk-probe', () => {
	marker.setAttribute('data-shared-chunk-rerun', String(++rerunCount));
	marker.setAttribute('data-shared-chunk-pathname', location.pathname);
});

console.log(`[e2e-shared-chunk:init] count=${initCount}`);
