"use client";
import { useLayoutEffect, useRef, type RefObject } from 'react';

const targets = '[data-motion-item], tbody > tr, article, .metric, .job-card, .company-card, .notification-card, .admin-metric, .admin-kpi, .card-grid > *, .saved-jobs-list > *, .company-search-card, .job-teaser, .chat-message';
const skeleton = '.loading-state, .route-loading, .skeleton-card, .table-skeleton-row, .data-skeleton, .chat-bubble-skeleton, .chat-list-skeleton';
const hidden = '[hidden], dialog:not([open])';
export function useDataEntrance(ref: RefObject<HTMLDivElement>) {
 const seen = useRef(new WeakSet<Element>());
 useLayoutEffect(() => {
  const root = ref.current;
  if (!root) return;
  const animations = new Map<HTMLElement, Animation>();
  const busyRoots = new Set<HTMLElement>();
  const dirty = new WeakSet<HTMLElement>();
  const scrollGuards = new Map<HTMLElement, ReturnType<typeof setTimeout>>();
  const releaseScrollGuard = (el: HTMLElement) => {
   clearTimeout(scrollGuards.get(el)); scrollGuards.delete(el);
   delete el.dataset.motionScrollGuard;
  };
  const guardScrollOverflow = (items: HTMLElement[]) => {
   const ancestors = new Set<HTMLElement>();
   items.forEach(item => {
    for (let parent = item.parentElement; parent && parent !== document.body; parent = parent.parentElement) ancestors.add(parent);
   });
   ancestors.forEach(el => {
    const style = getComputedStyle(el);
    const guarded = scrollGuards.has(el);
    if (!guarded && !/^(auto|scroll)$/.test(style.overflowY)) return;
    // Measure before adding transforms. Only a container whose real content
    // fits may suppress transient overflow from the 8px entrance offset.
    if (!guarded && el.scrollHeight > el.clientHeight + 1) return;
    if (guarded && el.scrollHeight > el.clientHeight + 8) { releaseScrollGuard(el); return; }
    clearTimeout(scrollGuards.get(el));
    el.dataset.motionScrollGuard = 'true';
    scrollGuards.set(el, setTimeout(() => releaseScrollGuard(el), 370));
   });
  };
  let replacingSkeleton = false;
  const eligible = (el: HTMLElement) => !el.closest(hidden) && !el.matches(skeleton) && !el.closest(skeleton) && !el.querySelector(skeleton);
  const retire = (el: HTMLElement) => {
   animations.get(el)?.cancel(); animations.delete(el);
   el.dataset.motionLayer = 'container'; el.dataset.enterState = 'complete';
  };
  const enter = (el: HTMLElement, index: number, refresh = false) => {
   if (!eligible(el) || el.closest('[aria-busy="true"], .table-refreshing, .data-refreshing')) return;
   const known = seen.current.has(el);
   if (!refresh && known) return;
   if (refresh && el.dataset.enterState === 'running') return;
   seen.current.add(el);
   el.dataset.motionLayer = 'item';
   if (!known && replacingSkeleton) el.dataset.enterFromSkeleton = 'true';
   el.style.setProperty('--stagger-index', String(Math.min(Math.max(index, 0), 5)));
   el.classList.add('animate-data-enter');
   if (!refresh || !known) { el.dataset.enterState = 'running'; return; }
   el.dataset.enterState = 'complete'; animations.get(el)?.cancel();
   const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
   const animation = el.animate([
    { opacity: 0, transform: reduced ? 'none' : 'translate3d(0, 8px, 0)' },
    { opacity: 1, transform: reduced ? 'none' : 'translate3d(0, 0, 0)' },
   ], { duration: 200, delay: Math.min(index, 5) * 25, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'both' });
   animations.set(el, animation);
   animation.onfinish = () => { if (animations.get(el) === animation) { animations.delete(el); animation.cancel(); } };
  };
  const reconcile = () => {
   const candidates = Array.from(root.querySelectorAll<HTMLElement>(targets)).filter(eligible);
   const leaves = candidates.filter(el => !candidates.some(child => child !== el && el.contains(child)));
   guardScrollOverflow(leaves.filter(el => !seen.current.has(el)));
   // A previously standalone card can acquire asynchronous records. Retire its motion first.
   root.querySelectorAll<HTMLElement>('[data-motion-layer="item"]').forEach(owner => {
    if (leaves.some(child => child !== owner && owner.contains(child))) retire(owner);
   });
   candidates.filter(el => !leaves.includes(el)).forEach(retire);
   leaves.forEach(el => enter(el, Array.from(el.parentElement?.children ?? []).indexOf(el)));
   if (!leaves.length && !root.querySelector(skeleton)) {
    const form = Array.from(root.querySelectorAll<HTMLFormElement>('.navigation-route:not([hidden]) main form')).find(eligible);
    if (form) { if (!seen.current.has(form)) guardScrollOverflow([form]); enter(form, 0); return [form]; }
   }
   return leaves;
  };
  const finish = (event: AnimationEvent) => {
   if (event.target instanceof HTMLElement && ['data-slide-up', 'data-from-skeleton', 'data-opacity-enter'].includes(event.animationName)) event.target.dataset.enterState = 'complete';
  };
  root.addEventListener('animationend', finish);
  root.querySelectorAll<HTMLElement>('[aria-busy="true"]').forEach(el => busyRoots.add(el));
  reconcile();
  const observer = new MutationObserver(records => {

   // Give data replacing a loading frame an immediate, softer entrance: the
   // frame has already supplied the visual feedback and should not be followed
   // by another staggered blank interval.
   replacingSkeleton = records.some(record => Array.from(record.removedNodes).some(node =>
    node instanceof Element && (node.matches(skeleton) || !!node.querySelector(skeleton))));
   const completed = new Set<HTMLElement>();
   for (const record of records) {
    if (record.type !== 'attributes' || !(record.target instanceof HTMLElement)) continue;
    const el = record.target;
    if (el.getAttribute('aria-busy') === 'true') busyRoots.add(el);
    else if (record.oldValue === 'true') completed.add(el);
   }
   for (const record of records) {
    if (record.type === 'attributes') continue;
    const node = record.target instanceof Element ? record.target : record.target.parentElement;
    const item = node?.closest<HTMLElement>('[data-motion-layer="item"]');
    if (item && Array.from(busyRoots).some(container => container.contains(node))) dirty.add(item);
   }
   const leaves = reconcile();
   replacingSkeleton = false;
   for (const container of completed) {
    busyRoots.delete(container);
    const refreshed = leaves.filter(el => container.contains(el) && dirty.has(el));
    guardScrollOverflow(refreshed);
    refreshed.forEach((el, index) => { dirty.delete(el); enter(el, index, true); });
   }
   for (const container of busyRoots) if (!container.isConnected) busyRoots.delete(container);
  });
  observer.observe(root, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['aria-busy'], attributeOldValue: true });
  return () => { root.removeEventListener('animationend', finish); observer.disconnect(); animations.forEach(animation => animation.cancel()); Array.from(scrollGuards.keys()).forEach(releaseScrollGuard); };
 }, [ref]);
}
