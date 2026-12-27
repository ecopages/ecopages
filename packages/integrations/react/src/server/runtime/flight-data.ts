/** The element that carries one piece of a part's Flight output to the browser, and its attributes. */
export const FLIGHT_DATA_TYPE = 'application/x-eco-flight';
export const FLIGHT_INSTANCE_ATTRIBUTE = 'data-eco-flight';
export const FLIGHT_KEY_ATTRIBUTE = 'data-eco-flight-key';
export const FLIGHT_INDEX_ATTRIBUTE = 'data-eco-flight-index';
export const FLIGHT_LAST_ATTRIBUTE = 'data-eco-flight-last';
export const FLIGHT_BASE64_ATTRIBUTE = 'data-eco-flight-base64';

export const FLIGHT_CONTENT_TYPE = 'text/x-component';

/**
 * Text for the inside of a script element: JSON with no `<`, so nothing in it can end the element.
 *
 * @remarks
 * It also holds no `__`. Core puts the markup of a Foreign Child in place of its `__…__` token anywhere in the finished
 * HTML, which in this script would be raw text inside a JSON string.
 */
export const encodeFlightText = (text: string): string =>
	JSON.stringify(text).replaceAll('<', '\\u003c').replaceAll('__', '_\\u005f');

export const decodeFlightText = (encoded: string): string => JSON.parse(encoded) as string;
