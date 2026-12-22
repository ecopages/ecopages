/** Adds `field` to `Vary`, and says whether it did: a `Vary` that names it already, or is `*`, stays as it is. */
export function addVaryField(headers: Headers, field: string): boolean {
	const fields = headers
		.get('Vary')
		?.split(',')
		.map((entry) => entry.trim().toLowerCase());
	if (fields?.includes('*') || fields?.includes(field.toLowerCase())) return false;
	headers.append('Vary', field);
	return true;
}
