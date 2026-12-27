/**
 * The static bootstrap of React Island Hosts.
 *
 * @remarks
 * Core links it as a package script on every Page that has React islands, so every Page loads this one module.
 * It hydrates each Island Host in place from the module URL and component id the server stamped on the host.
 */
import { hydrateRoot } from 'react-dom/client';
import { createElement, useEffect, useLayoutEffect } from 'react';
import { bootIslands } from './island-hydration.ts';

/** For Islands with a trigger, whose bootstrap imports this module when the first one fires. */
export const hydrateIslandHost = bootIslands({
	runtime: { hydrateRoot, createElement, useEffect, useLayoutEffect } as Parameters<typeof bootIslands>[0]['runtime'],
});
