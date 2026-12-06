import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared';
import { Brand } from '@/components/brand';
import { appName, repoUrl } from './shared';

export function baseOptions(): BaseLayoutProps {
  return {
    nav: {
      title: <Brand name={appName} />,
    },
    githubUrl: repoUrl,
    links: [{ text: 'Docs', url: '/docs', active: 'nested-url' }],
  };
}
