"use client";

import * as SelectPrimitive from "@radix-ui/react-select";
import { Check, ChevronDown, ChevronUp } from "lucide-react";
import { Children, Fragment, forwardRef, isValidElement, useImperativeHandle, useRef, useState, type ReactNode, type SelectHTMLAttributes } from "react";

type Props = SelectHTMLAttributes<HTMLSelectElement>;
type Option = { value: string; label: ReactNode; disabled: boolean; group?: string };

function readOptions(children: ReactNode, group?: string, disabled = false): Option[] {
  return Children.toArray(children).flatMap(child => {
    if (!isValidElement<{ value?: string | number; children?: ReactNode; label?: string; disabled?: boolean }>(child)) return [];
    if (child.type === Fragment) return readOptions(child.props.children, group, disabled);
    if (child.type === "optgroup") return readOptions(child.props.children, child.props.label, disabled || !!child.props.disabled);
    if (child.type !== "option") return [];
    return [{ value: String(child.props.value ?? child.props.children ?? ""), label: child.props.children, disabled: disabled || !!child.props.disabled, group }];
  });
}

/** Preserve native change events, form values and validation while styling the popup. */
export const Select = forwardRef<HTMLSelectElement, Props>(function Select({ children, className = "select", style, id, value, defaultValue, onChange, onInvalid, ...props }, forwardedRef) {
  const native = useRef<HTMLSelectElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [localValue, setLocalValue] = useState(defaultValue === undefined ? undefined : String(defaultValue));
  useImperativeHandle(forwardedRef, () => native.current!);
  const options = readOptions(children);
  const selected = String(value ?? localValue ?? options[0]?.value ?? "");
  const selectedOption = options.find(option => option.value === selected);
  if (props.multiple || (props.size && props.size > 1)) return <select {...props} ref={native} id={id} className={className} style={style} value={value} defaultValue={defaultValue} onChange={onChange} onInvalid={onInvalid}>{children}</select>;
  return <>
    <SelectPrimitive.Root open={open} onOpenChange={setOpen} value={JSON.stringify(selected)} disabled={props.disabled} onValueChange={encoded => {
      const next = JSON.parse(encoded) as string;
      const element = native.current;
      if (!element) return;
      element.value = next;
      element.dispatchEvent(new Event("change", { bubbles: true }));
    }}>
      <SelectPrimitive.Trigger ref={trigger} id={id} className={`styled-select-trigger ${className}`} style={style} aria-label={props["aria-label"]} aria-labelledby={props["aria-labelledby"]} aria-describedby={props["aria-describedby"]} aria-invalid={props["aria-invalid"]} aria-required={props.required} title={props.title}>
        <SelectPrimitive.Value>{selectedOption?.label ?? selected}</SelectPrimitive.Value>
        <SelectPrimitive.Icon className="styled-select-chevron"><ChevronDown size={16} aria-hidden="true" /></SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal container={trigger.current?.closest("dialog") ?? undefined}>
        <SelectPrimitive.Content className="styled-select-popup" position="popper" align="start" sideOffset={6} collisionPadding={12}>
          <SelectPrimitive.ScrollUpButton className="styled-select-scroll"><ChevronUp size={16} /></SelectPrimitive.ScrollUpButton>
          <SelectPrimitive.Viewport className="styled-select-options">
            {options.map((option, index) => <Fragment key={`${option.value}-${index}`}>
              {option.group && options[index - 1]?.group !== option.group && <div className="styled-select-group">{option.group}</div>}
              <SelectPrimitive.Item className="styled-select-option" data-option-value={option.value} value={JSON.stringify(option.value)} disabled={option.disabled}>
                <SelectPrimitive.ItemText>{option.label}</SelectPrimitive.ItemText>
                <SelectPrimitive.ItemIndicator className="styled-select-check"><Check size={16} /></SelectPrimitive.ItemIndicator>
              </SelectPrimitive.Item>
            </Fragment>)}
          </SelectPrimitive.Viewport>
          <SelectPrimitive.ScrollDownButton className="styled-select-scroll"><ChevronDown size={16} /></SelectPrimitive.ScrollDownButton>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
    <select {...props} ref={native} className="styled-select-native" aria-hidden="true" tabIndex={-1} value={value} defaultValue={defaultValue} onChange={event => { setLocalValue(event.currentTarget.value); onChange?.(event); }} onInvalid={event => { onInvalid?.(event); event.preventDefault(); trigger.current?.focus(); }}>{children}</select>
  </>;
});
