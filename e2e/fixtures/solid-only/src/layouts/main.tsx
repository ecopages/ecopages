import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';

export const Main = eco.layout<JSX.Element>({ render: (props) => <main>{props.children}</main> });
