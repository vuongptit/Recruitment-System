"use client";
import { forwardRef, useRef, useState, type InputHTMLAttributes } from 'react';
import { Search, X, LoaderCircle } from 'lucide-react';
type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'className'> & { className?: string; inputClassName?: string; surface?: 'subtle' | 'white'; onClear?: () => void; loading?: boolean };
export const SearchInput = forwardRef<HTMLInputElement, Props>(function SearchInput({ className = '', inputClassName = '', type = 'search', value, defaultValue, onChange, onClear, surface = 'subtle', disabled, readOnly, loading = false, ...props }, forwardedRef) {
 const inputRef = useRef<HTMLInputElement | null>(null);
 const [uncontrolledValue, setUncontrolledValue] = useState(String(defaultValue ?? ''));
 const hasValue = String(value ?? uncontrolledValue).length > 0;
 function clear() {
  const input = inputRef.current;
  if (!input || disabled || readOnly) return;
  if (onClear) onClear();
  else {
   // Bypass React's value tracker so the real input event updates existing onChange handlers.
   Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, '');
   input.dispatchEvent(new Event('input', { bubbles: true }));
   setUncontrolledValue('');
  }
  input.focus();
 }
 return <div className={'careerhub-search-input ' + className} data-surface={surface} data-disabled={disabled || undefined}>
  {loading ? <LoaderCircle className="search-input-spinner" size={16} role="status" aria-label="Đang tìm kiếm" /> : <Search className="search-input-icon" size={16} aria-hidden="true" />}
  <input {...props} aria-label={props["aria-label"] ?? (props.id ? undefined : props.placeholder || "Tìm kiếm")} ref={node => { inputRef.current = node; if (typeof forwardedRef === 'function') forwardedRef(node); else if (forwardedRef) forwardedRef.current = node; }} className={inputClassName} type={type} value={value} defaultValue={defaultValue} disabled={disabled} readOnly={readOnly} onChange={event => { setUncontrolledValue(event.target.value); onChange?.(event); }} />
  <span className="search-input-clear-slot">{hasValue && !disabled && !readOnly && <button className="search-input-clear" type="button" aria-label="Xóa từ khóa" title="Xóa từ khóa" onMouseDown={event => event.preventDefault()} onClick={clear}><X size={12} aria-hidden="true" /></button>}</span>
 </div>;
});
