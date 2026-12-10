import { createRouter } from '@ecopages/browser-router/client';
import { registerCodeCopy, registerHeadingAnchors } from '@ecopages/docs-kit/components';
import '@ecopages/docs-kit/search/docs-search';

createRouter();
registerCodeCopy();
registerHeadingAnchors();
