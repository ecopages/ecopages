import { eco } from '../src/eco/eco.ts';
import type { LayoutProps } from '../src/types/contracts.ts';

type OtherElement = { node: string };

const Shared = eco.layout<string, LayoutProps<unknown>>({ render: ({ children }) => String(children) });

// a Layout with wide children wraps a Page of its own Integration and one of another
eco.page<{}, string>({ layout: Shared, render: () => '' });
eco.page<{}, OtherElement | string>({ layout: Shared, render: () => ({ node: '' }) });

const Own = eco.layout<string>({ render: ({ children }) => children });
eco.page<{}, string>({ layout: Own, render: () => '' });
// @ts-expect-error a Layout that takes only strings cannot wrap another element type
eco.page<{}, OtherElement | string>({ layout: Own, render: () => ({ node: '' }) });

// @ts-expect-error a Layout must take children
eco.layout<string, { title: string }>({ render: ({ title }) => title });
