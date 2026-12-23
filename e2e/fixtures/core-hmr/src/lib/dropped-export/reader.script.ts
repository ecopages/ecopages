import { count } from './numbers.ts';

const output = document.querySelector('[data-testid="dropped-export"]');
if (output) output.textContent = `count ${count}`;
