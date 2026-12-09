"use client";

import { Sparkles } from "lucide-react";
import { useEffect, useState } from "react";

export function AiAssistantTrigger({ onOpen }: { onOpen?: () => void }) {
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const update = (event: Event) => setOpen((event as CustomEvent<boolean>).detail);
    const enable = () => setReady(true);
    window.addEventListener("careerhub:ai-chat-state", update);
    window.addEventListener("careerhub:ai-chat-ready", enable);
    if (document.body.classList.contains("candidate-ai-enabled")) setReady(true);
    return () => {
      window.removeEventListener("careerhub:ai-chat-state", update);
      window.removeEventListener("careerhub:ai-chat-ready", enable);
    };
  }, []);
  return <button type="button" className="ai-assistant-trigger" disabled={!ready} aria-label="Mở Trợ lý AI CareerHub" aria-haspopup="dialog" aria-expanded={open} aria-controls="careerhub-ai-dialog" onClick={() => {
    onOpen?.();
    window.dispatchEvent(new Event("careerhub:toggle-ai-chat"));
  }}><Sparkles size={18} aria-hidden="true" />Trợ lý AI</button>;
}
