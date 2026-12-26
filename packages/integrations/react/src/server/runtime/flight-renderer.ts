/// <reference path="../react-server-dom-parcel.d.ts" />

/**
 * React's Flight renderer, with the React it renders with.
 *
 * @remarks
 * The build loads it as a module of server components, so both are the `react-server` build those components import.
 *
 * @module
 */

export { createElement } from 'react';
export { renderToPipeableStream } from 'react-server-dom-parcel/server.node';
