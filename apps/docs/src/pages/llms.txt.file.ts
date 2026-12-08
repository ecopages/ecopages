import { eco } from '@ecopages/core';
import { entries } from 'ecopages:content/docs';
import { renderLlmsIndex } from '@/lib/docs/llms-index';
import { configuredSiteOrigin } from '@/lib/docs/site-meta';

export default eco.file({ content: () => renderLlmsIndex(entries, configuredSiteOrigin()) });
