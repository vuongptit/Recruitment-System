"use client";

import { useLayoutEffect, useRef, type ReactNode } from 'react';
import styles from './CollapsibleRegion.module.css';

export function CollapsibleRegion({ open, id, children }: { open: boolean; id: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (ref.current) ref.current.inert = !open;
  }, [open]);
  return <div ref={ref} id={id} className={styles.region} data-open={open} aria-hidden={!open}>
    <div className={styles.inner}>{children}</div>
  </div>;
}
