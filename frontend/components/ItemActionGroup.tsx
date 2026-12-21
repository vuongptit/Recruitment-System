"use client";
import { useRef, useState, type ReactNode } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Pencil, Trash2, X } from 'lucide-react';
import { NavigationLink } from './NavigationFeedback';
import { toUserMessage } from '@/lib/apiClientCore';
import { ErrorMessage } from "@/components/ErrorMessage";
export type DeleteAction = (beforeCommit: () => Promise<void>) => void | boolean | Promise<void | boolean>;
export function ConfirmAction({ onConfirm, disabled = false, children, title = 'Xác nhận xóa?', confirmLabel = 'Xóa', description }: { onConfirm: DeleteAction; disabled?: boolean; children: ReactNode; title?: string; confirmLabel?: string; description?: string }) {
 const [open, setOpen] = useState(false); const [pending, setPending] = useState(false); const [error, setError] = useState('');
 const lock = useRef(false); const anchor = useRef<HTMLSpanElement>(null);
 async function confirm() {
  if (lock.current || disabled) return;
  lock.current = true; setPending(true);
  try {
   const result = await onConfirm(async () => {
    const item = anchor.current?.closest<HTMLElement>('[data-action-item], article, li, tr');
    if (!item || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    await item.animate([{opacity: 1}, {opacity: 0}], {duration: 180, fill: 'forwards'}).finished;
   });
   if (result !== false) { setOpen(false); setError(''); } else setError("Chưa hoàn tất thao tác. Vui lòng thử lại.");
  } catch (cause) { setError(toUserMessage(cause)); }
  finally { lock.current = false; setPending(false); }
 }
 return <span ref={anchor} className="confirm-action-anchor"><Popover.Root open={open} onOpenChange={value => { if (!pending) { setOpen(value); setError(''); } }}><Popover.Trigger asChild>{children}</Popover.Trigger><Popover.Portal><Popover.Content className="item-action-popover" sideOffset={8} align="end" collisionPadding={12} onInteractOutside={event => { if (pending) event.preventDefault(); }} onEscapeKeyDown={event => { if (pending) event.preventDefault(); }} aria-label={title}>
 <strong>{title}</strong>{description && <p className="item-action-description">{description}</p>}<ErrorMessage kind="form">{error || null}</ErrorMessage><div><button type="button" disabled={pending} onClick={() => { setOpen(false); setError(''); }}>Hủy</button><button className="confirm-delete-button" type="button" disabled={pending || disabled} aria-busy={pending} onClick={() => void confirm()}>{pending ? 'Đang xử lý…' : confirmLabel}</button></div>
 </Popover.Content></Popover.Portal></Popover.Root></span>;
}
export function ItemActionGroup({ onEdit, editHref, onDelete, disabled = false, label = '', deleteDescription, editExpanded, editControls }: { editExpanded?: boolean; editControls?: string; onEdit?: () => void; editHref?: string; onDelete?: DeleteAction; disabled?: boolean; label?: string; deleteDescription?: string }) {
 return <div className="item-action-group">{editHref && !disabled ? <NavigationLink className="item-action-button item-edit-button" href={editHref} title="Sửa" aria-label={'Sửa ' + label}><Pencil size={16} aria-hidden="true" /></NavigationLink> : onEdit || editHref ? <button className="item-action-button item-edit-button" type="button" disabled={disabled} onClick={onEdit} aria-expanded={editExpanded} aria-controls={editControls} title="Sửa" aria-label={'Sửa ' + label}><Pencil size={16} aria-hidden="true" /></button> : null}
 {onDelete && <ConfirmAction onConfirm={onDelete} disabled={disabled} description={deleteDescription}><button className="item-action-button item-delete-button" type="button" disabled={disabled} title="Xóa" aria-label={'Xóa ' + label}><Trash2 size={16} aria-hidden="true" /></button></ConfirmAction>}</div>;
}
export function ChipRemoveButton({ onDelete, disabled, label, confirm = true }: { onDelete: DeleteAction; disabled?: boolean; label: string; confirm?: boolean }) {
 if (!confirm) return <button className="chip-remove-button" type="button" disabled={disabled} title="Xóa" aria-label={"Xóa " + label} onClick={() => void onDelete(async () => {})}><X size={12} aria-hidden="true" /></button>;
 return <ConfirmAction onConfirm={onDelete} disabled={disabled}><button className="chip-remove-button" type="button" disabled={disabled} title="Xóa" aria-label={'Xóa ' + label}><X size={12} aria-hidden="true" /></button></ConfirmAction>;
}
