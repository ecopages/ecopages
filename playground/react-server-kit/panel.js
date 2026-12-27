import './panel.css';
import { createElement } from 'react';

export const Panel = ({ children }) =>
	createElement('section', { className: 'kit-panel', 'data-testid': 'kit-panel' }, children);
