"use client";

import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

type FeedbackTone = "success" | "error" | "info";
type FeedbackMessage = { message: string; tone: FeedbackTone };
type FeedbackItem = FeedbackMessage & { id: string; open: boolean };

const FeedbackContext = createContext<((message: FeedbackMessage) => void) | null>(null);
const icons = { success: CheckCircle2, error: AlertCircle, info: Info };

export function useFeedbackToast() {
  const notify = useContext(FeedbackContext);
  if (!notify) throw new Error("FeedbackToastProvider is required");
  return notify;
}

function FeedbackCard({ item, close, remove }: { item: FeedbackItem; close: (id: string) => void; remove: (id: string) => void }) {
  useEffect(() => {
    const timer = setTimeout(() => item.open ? close(item.id) : remove(item.id), item.open ? 2000 : 240);
    return () => clearTimeout(timer);
  }, [item.id, item.open, close, remove]);

  const Icon = icons[item.tone];
  return <div className="feedback-toast" data-tone={item.tone} data-state={item.open ? "open" : "closed"} role={item.tone === "error" ? "alert" : "status"} aria-hidden={!item.open}>
    <Icon className="feedback-toast-icon" size={18} aria-hidden="true" />
    <span>{item.message}</span>
    <button type="button" className="feedback-toast-close" aria-label="Đóng thông báo" tabIndex={item.open ? 0 : -1} onClick={() => close(item.id)}><X size={14} aria-hidden="true" /></button>
  </div>;
}

export function FeedbackToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<FeedbackItem[]>([]);
  const close = useCallback((id: string) => setItems(current => current.map(item => item.id === id ? { ...item, open: false } : item)), []);
  const remove = useCallback((id: string) => setItems(current => current.filter(item => item.id !== id)), []);
  const notify = useCallback((message: FeedbackMessage) => {
    const next: FeedbackItem = { ...message, id: crypto.randomUUID(), open: true };
    setItems(current => [next, ...current.map(item => ({ ...item, open: false }))].slice(0, 4));
  }, []);

  return <FeedbackContext.Provider value={notify}>
    {children}
    <div className="feedback-toast-viewport" role="region" aria-label="Phản hồi thao tác">{items.map(item => <FeedbackCard key={item.id} item={item} close={close} remove={remove} />)}</div>
  </FeedbackContext.Provider>;
}
