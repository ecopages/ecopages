import type { EcopagesApp } from '../src/adapters/create-app.ts';
import { eco } from '../src/eco/eco.ts';
import type { ErrorPageTemplateProps } from '../src/types/contracts.ts';

declare const app: EcopagesApp;

// a view that ignores the error, imported or behind a loader
const Plain = eco.page({ render: () => 'Not found' });
app.notFound(Plain).errorPage(404, async () => ({ default: Plain }));

// a view that shows it
const WithMessage = eco.page({ render: ({ message, status }: ErrorPageTemplateProps) => `${status} ${message}` });
app.notFound(WithMessage).serverError(async () => ({ default: WithMessage }));

const Product = eco.page({ render: ({ sku }: { sku: string }) => sku });
// @ts-expect-error an error page is never given a sku
app.notFound(Product);
