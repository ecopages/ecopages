import type { DocsSections } from '../config/options.ts';

/** The sidebar title of a slug segment, or the segment itself when the site does not declare it. */
export function sectionTitle(sections: DocsSections, segment: string): string {
	return Object.hasOwn(sections, segment) ? sections[segment]!.title : segment;
}
