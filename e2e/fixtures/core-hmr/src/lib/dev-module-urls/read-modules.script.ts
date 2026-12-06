import legacy, { greeting } from './legacy.cjs';
import { from as fromTs } from './twin.ts';
import { from as fromTsx } from './twin.tsx';

const output = document.querySelector('[data-testid="dev-module-urls"]');
if (output) output.textContent = [greeting, legacy.greeting, fromTs, fromTsx].join(' ');
