import './badge.css';
import { createElement } from 'react';
import { Panel } from './panel.js';

export const Badge = () =>
	createElement(Panel, null, createElement('b', { className: 'kit-badge', 'data-testid': 'kit-badge' }, 'badge'));
