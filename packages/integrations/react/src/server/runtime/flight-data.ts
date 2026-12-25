/** The element that carries one piece of a part's Flight output to the browser, and its attributes. */
export const FLIGHT_DATA_TYPE = 'application/x-eco-flight';
export const FLIGHT_INSTANCE_ATTRIBUTE = 'data-eco-flight';
export const FLIGHT_KEY_ATTRIBUTE = 'data-eco-flight-key';
export const FLIGHT_INDEX_ATTRIBUTE = 'data-eco-flight-index';
export const FLIGHT_LAST_ATTRIBUTE = 'data-eco-flight-last';

export const FLIGHT_CONTENT_TYPE = 'text/x-component';

/** Text for the inside of a script element: JSON with no `<`, so nothing in it can end the element. */
export const encodeFlightText = (text: string): string => JSON.stringify(text).replaceAll('<', '\\u003c');

export const decodeFlightText = (encoded: string): string => JSON.parse(encoded) as string;
