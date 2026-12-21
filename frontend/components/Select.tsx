"use client";

import * as SelectPrimitive from "@radix-ui/react-select";
import { Check, ChevronDown, ChevronUp } from "lucide-react";
import {
  Children,
  Fragment,
  forwardRef,
  isValidElement,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";

type Props = SelectHTMLAttributes<HTMLSelectElement> & {
  "data-filtered"?: boolean | "true" | "false";
  leadingIcon?: ReactNode;
};
type Option = { value: string; label: ReactNode; disabled: boolean; group?: string };

const SELECT_OPEN_EVENT = "careerhub:select-open";

function readOptions(children: ReactNode, group?: string, disabled = false): Option[] {
  return Children.toArray(children).flatMap(child => {
    if (!isValidElement<{ value?: string | number; children?: ReactNode; label?: string; disabled?: boolean }>(child)) return [];
    if (child.type === Fragment) return readOptions(child.props.children, group, disabled);
    if (child.type === "optgroup") return readOptions(child.props.children, child.props.label, disabled || !!child.props.disabled);
    if (child.type !== "option") return [];
    return [{ value: String(child.props.value ?? child.props.children ?? ""), label: child.props.children, disabled: disabled || !!child.props.disabled, group }];
  });
}

function getEventPoint(original: Event): { x: number; y: number } | null {
  if ("clientX" in original && "clientY" in original) {
    const { clientX, clientY } = original as MouseEvent | PointerEvent;
    if (Number.isFinite(clientX) && Number.isFinite(clientY)) {
      return { x: clientX, y: clientY };
    }
  }
  if ("touches" in original) {
    const touch = (original as TouchEvent).touches[0] ?? (original as TouchEvent).changedTouches[0];
    if (touch) return { x: touch.clientX, y: touch.clientY };
  }
  return null;
}

function findAnotherSelectTriggerAt(
  currentTrigger: HTMLButtonElement | null,
  clientX: number,
  clientY: number,
): HTMLButtonElement | null {
  const currentDialog = currentTrigger?.closest("dialog") ?? null;
  const triggers = document.querySelectorAll<HTMLButtonElement>("button.styled-select-trigger:not(:disabled)");
  for (const candidate of triggers) {
    if (candidate === currentTrigger) continue;
    if ((candidate.closest("dialog") ?? null) !== currentDialog) continue;
    const rect = candidate.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    if (clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom) {
      // Do NOT check computed pointerEvents here: Radix DismissableLayer sets
      // `body { pointer-events: none }` while open, which inherits onto every trigger.
      const style = window.getComputedStyle(candidate);
      if (style.visibility !== "hidden" && style.display !== "none" && style.opacity !== "0") {
        return candidate;
      }
    }
  }
  return null;
}

function scheduleRemoteOpen(nextTrigger: HTMLButtonElement) {
  let triggered = false;
  const fire = () => {
    if (triggered) return;
    triggered = true;
    window.removeEventListener("pointerup", onRelease, true);
    window.removeEventListener("mouseup", onRelease, true);
    window.clearTimeout(fallbackTimer);
    requestAnimationFrame(() => {
      nextTrigger.dispatchEvent(new CustomEvent(SELECT_OPEN_EVENT));
    });
  };
  const onRelease = () => fire();
  window.addEventListener("pointerup", onRelease, { once: true, capture: true });
  window.addEventListener("mouseup", onRelease, { once: true, capture: true });
  const fallbackTimer = window.setTimeout(fire, 180);
}

/** Preserve native change events, form values and validation while styling the popup. */
export const Select = forwardRef<HTMLSelectElement, Props>(function Select({ children, className = "select", style, id, value, defaultValue, onChange, onInvalid, leadingIcon, "data-filtered": dataFiltered, ...props }, forwardedRef) {
  const native = useRef<HTMLSelectElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [localValue, setLocalValue] = useState(defaultValue === undefined ? undefined : String(defaultValue));
  useImperativeHandle(forwardedRef, () => native.current!);

  useEffect(() => {
    const button = trigger.current;
    if (!button) return;
    const handleRemoteOpen = () => {
      if (button.disabled) return;
      button.focus();
      setOpen(true);
    };
    button.addEventListener(SELECT_OPEN_EVENT, handleRemoteOpen);
    return () => button.removeEventListener(SELECT_OPEN_EVENT, handleRemoteOpen);
  }, []);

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
      <SelectPrimitive.Trigger ref={trigger} id={id} className={`styled-select-trigger ${className}`} style={style} data-filtered={dataFiltered ? "true" : undefined} aria-label={props["aria-label"]} aria-labelledby={props["aria-labelledby"]} aria-describedby={props["aria-describedby"]} aria-invalid={props["aria-invalid"]} aria-required={props.required} title={props.title}>
        {leadingIcon && <span className="styled-select-leading-icon" aria-hidden="true">{leadingIcon}</span>}
        <SelectPrimitive.Value>{selectedOption?.label ?? selected}</SelectPrimitive.Value>
        <SelectPrimitive.Icon className="styled-select-chevron"><ChevronDown size={16} aria-hidden="true" /></SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal container={trigger.current?.closest("dialog") ?? undefined}>
        <SelectPrimitive.Content
          className="styled-select-popup"
          position="popper"
          align="start"
          sideOffset={6}
          collisionPadding={12}
          onPointerDownOutside={(event) => {
            const point = getEventPoint(event.detail.originalEvent);
            if (!point) return;
            const nextTrigger = findAnotherSelectTriggerAt(trigger.current, point.x, point.y);
            if (!nextTrigger) return;
            scheduleRemoteOpen(nextTrigger);
          }}
        >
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
