/**
 * Starts the client router with the options of the Page the document came with.
 * @module
 */
import type { ClientRouterOptions } from '@ecopages/core/client';
import { ROUTER_ATTRIBUTE } from '../root/root-element.ts';
import { startSolidRouter } from './solid-router.ts';

const options = document.querySelector(`[${ROUTER_ATTRIBUTE}]`)?.getAttribute(ROUTER_ATTRIBUTE);

startSolidRouter(JSON.parse(options ?? '{}') as ClientRouterOptions);
