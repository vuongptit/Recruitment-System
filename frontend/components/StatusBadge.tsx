import type { CSSProperties, ReactNode } from 'react';
import { getStatusPresentation, type StatusGroup, statusGroups } from '@/lib/statusPresentation';
export function StatusBadge({ tone = 'neutral', status, group, children }: { tone?: string; status?: string; group?: StatusGroup; children: ReactNode }) {
 const config = group ? { group, ...statusGroups[group] } : getStatusPresentation(status, typeof children === 'string' ? children : undefined, tone);
 return <span className="badge status-badge" data-status-group={config.group} style={{ '--status-bg': config.background, '--status-text': config.color, '--status-dot': config.dot } as CSSProperties}><span className="status-badge-dot" aria-hidden="true" />{children}</span>;
}
