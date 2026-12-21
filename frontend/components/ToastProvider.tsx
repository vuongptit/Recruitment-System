"use client";

import * as Toast from "@radix-ui/react-toast";
import Link from "next/link";
import { ArrowUpRight, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useCurrentAccount } from "./SessionGate";
import { NotificationTypeIcon } from "./NotificationTypeIcon";

export type ToastTone = "success" | "error" | "info";
type ToastMessage = { title: string; description?: string; tone?: ToastTone; href?: string; notificationType: string };
type ToastItem = ToastMessage & { id: string; open: boolean };
const Context = createContext<((message: ToastMessage) => void) | null>(null);
export function useToast() {
  const notify = useContext(Context);
  if (!notify) throw new Error("ToastProvider is required");
  return notify;
}

function ToastCard({ item, remove, close }: { item: ToastItem; remove: (id: string) => void; close: (id: string) => void }) {
  const account = useCurrentAccount();
  useEffect(() => {
    if (item.open) return;
    const timer = setTimeout(() => remove(item.id), 160);
    return () => clearTimeout(timer);
  }, [item.open, remove, item.id]);
  return <Toast.Root open={item.open} onOpenChange={open => { if (!open) close(item.id); }} className="push-toast" data-tone={item.tone || "info"} type={item.tone === "error" ? "foreground" : "background"}>
    <NotificationTypeIcon type={item.notificationType} className="push-toast-icon" />
    <div className="push-toast-copy"><Toast.Title className="push-toast-title">{item.title}</Toast.Title>
      {item.description && <Toast.Description className="push-toast-description">{item.description}</Toast.Description>}
      {item.href && <Toast.Action asChild altText="Mở nội dung thông báo"><Link href={item.href} className="push-toast-link notification-detail-link" onClick={() => close(item.id)}>Xem chi tiết <ArrowUpRight size={14} aria-hidden="true" /></Link></Toast.Action>}
      {account?.role === "CANDIDATE" && item.notificationType.toLowerCase().includes("interview") && <div><Link href="/candidate/interviews" className="push-toast-schedule" onClick={() => close(item.id)}>Đặt lịch hẹn</Link></div>}
    </div>
    <Toast.Close className="push-toast-close" aria-label="Đóng thông báo"><X size={16} /></Toast.Close>
  </Toast.Root>;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const account = useCurrentAccount();
  const [items, setItems] = useState<ToastItem[]>([]);
  const notify = useCallback((message: ToastMessage) => {
    const item: ToastItem = { ...message, id: crypto.randomUUID(), open: true };
    setItems([item]);
  }, []);
  const remove = useCallback((id: string) => setItems(current => current.filter(item => item.id !== id)), []);
  const close = useCallback((id: string) => setItems(current => current.map(item => item.id === id ? { ...item, open: false } : item)), []);
  useEffect(() => { setItems([]); }, [account?.id]);
  return <Context.Provider value={notify}>
    {children}
    <Toast.Provider swipeDirection="right" duration={5000} label="Thông báo">
      {items.map(item => <ToastCard key={item.id} item={item} remove={remove} close={close} />)}
      <Toast.Viewport className="push-toast-viewport" label="Thông báo mới" />
    </Toast.Provider>
  </Context.Provider>;
}
