import { createRouter } from '@ecopages/browser-router/client';

document.body.dataset.layoutScript = 'ran';

createRouter({ prefetch: { strategy: 'intent', delay: 0 } });
