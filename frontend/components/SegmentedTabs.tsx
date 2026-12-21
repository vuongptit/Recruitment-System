"use client";
import type { HTMLAttributes, KeyboardEvent } from 'react';
import { SlidingTabIndicator } from './SlidingTabIndicator';
type Props = HTMLAttributes<HTMLElement> & { activeKey: string; as?: 'nav' | 'div' };
export function SegmentedTabs({ activeKey, as: Tag = 'div', className = '', children, onKeyDown, ...props }: Props) {
 function handleKey(event: KeyboardEvent<HTMLElement>) {
  onKeyDown?.(event);
  if (event.defaultPrevented || !['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
  const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>(':scope > button:not(:disabled)'));
  const index = items.indexOf(event.target as HTMLButtonElement);
  if (index < 0) return;
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length;
  event.preventDefault(); items[next]?.focus(); items[next]?.click();
 }
 return <Tag {...props} className={Array.from(new Set(('segmented-tabs sliding-tabs-host ' + className).split(/\s+/))).join(' ')} onKeyDown={handleKey}><SlidingTabIndicator activeKey={activeKey} />{children}</Tag>;
}
