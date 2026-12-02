"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Cpu,
  MessageSquare,
  Send,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  DEFAULT_AI_MODELS,
  askAssistant,
  fetchAiModels,
  type AiModelOption,
} from "@/lib/api";
import type { AssistantResponse } from "@/lib/types";

interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "error";
  text: string;
  response?: AssistantResponse;
}

const QUICK_PROMPTS = [
  "What does my latest report contain?",
  "Compare my latest two reports",
  "Show all my previous Hemoglobin measurements",
  "Show the historical trend of Vitamin D",
];

/**
 * Floating bottom-right chatbot launcher and right-side slide-in drawer
 * grounded in the user's stored laboratory reports.
 */
export function FloatingChatDrawer() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [consent, setConsent] = useState(false);
  const [availableModels, setAvailableModels] = useState<AiModelOption[]>(DEFAULT_AI_MODELS);
  const [selectedModel, setSelectedModel] = useState("auto");
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const nextIdRef = useRef(1);

  useEffect(() => {
    let cancelled = false;
    fetchAiModels()
      .then((models) => {
        if (!cancelled && models.length > 0) setAvailableModels(models);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 220);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, loading]);

  async function sendQuestion(rawText: string) {
    const trimmed = rawText.trim();
    if (!trimmed || loading) return;

    const nextId = () => {
      const val = nextIdRef.current;
      nextIdRef.current += 1;
      return val;
    };

    const userMsg: ChatMessage = {
      id: `u-${nextId()}`,
      role: "user",
      text: trimmed,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setLoading(true);

    try {
      const res = await askAssistant(trimmed, consent, selectedModel);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${nextId()}`,
          role: "assistant",
          text: res.answer,
          response: res,
        },
      ]);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Unable to reach MediTrack AI assistant right now.";
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${nextId()}`,
          role: "error",
          text: msg,
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      {/* Floating Bottom-Right Circle Launcher (Expands on Hover) */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open MediTrack AI chatbot"
        aria-expanded={open}
        className={`group no-print fixed bottom-5 right-5 z-40 inline-flex h-12 items-center justify-center rounded-full border border-[#2B3F39]/30 bg-[#244B43] px-3 text-xs font-semibold text-[#F8F7F0] shadow-xl transition-all duration-300 hover:bg-[#1A3832] hover:px-4 hover:shadow-2xl focus-visible:px-4 ${
          open ? "pointer-events-none scale-95 opacity-0" : "scale-100 opacity-100"
        }`}
      >
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#397F79] text-white">
          <MessageSquare className="h-3.5 w-3.5" />
        </span>
        <span className="max-w-0 overflow-hidden whitespace-nowrap opacity-0 transition-all duration-300 group-hover:ml-2.5 group-hover:max-w-[140px] group-hover:opacity-100 group-focus-visible:ml-2.5 group-focus-visible:max-w-[140px] group-focus-visible:opacity-100">
          Ask MediTrack AI
        </span>
      </button>

      {/* Backdrop */}
      <div
        aria-hidden="true"
        onClick={() => setOpen(false)}
        className={`no-print fixed inset-0 z-40 bg-black/25 backdrop-blur-[1px] transition-opacity duration-300 ${
          open ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      />

      {/* Right-Side Slide-In Chat Panel */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="MediTrack AI Assistant"
        aria-hidden={!open}
        className={`no-print fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col border-l border-[#D8D4C5] bg-[#F8F7F0] shadow-2xl transition-transform duration-300 ease-out ${
          open ? "translate-x-0" : "pointer-events-none translate-x-full"
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#D8D4C5] bg-[#F3F0E5] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#2B3F39]/25 bg-[#244B43] text-white">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-editorial text-base font-bold leading-tight text-[#244B43]">
                MediTrack AI Assistant
              </h2>
              <p className="text-[11px] text-[#4A5D58]">
                Grounded in your stored lab reports
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => setMessages([])}
                title="Clear conversation"
                className="rounded-lg p-1.5 text-[#4A5D58] hover:bg-white/70 hover:text-[#244B43]"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close chatbot"
              className="rounded-lg p-1.5 text-[#4A5D58] hover:bg-white/70 hover:text-[#244B43]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Message Stream */}
        <div
          ref={scrollRef}
          className="flex-1 space-y-3 overflow-y-auto px-4 py-4"
        >
          {messages.length === 0 ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-[#D8D4C5] bg-white p-4 text-xs leading-relaxed text-[#1A2E29]">
                <p className="font-semibold text-[#244B43]">
                  Welcome to MediTrack AI
                </p>
                <p className="mt-1 text-[#4A5D58]">
                  Ask questions about your uploaded laboratory reports, biomarker
                  history, or report comparisons. Responses cite your local records
                  and remain strictly educational.
                </p>
              </div>

              <div className="space-y-2">
                <p className="px-1 text-[11px] font-semibold uppercase tracking-wider text-[#6E7F7A]">
                  Suggested Questions
                </p>
                <div className="flex flex-col gap-2">
                  {QUICK_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void sendQuestion(prompt)}
                      className="rounded-xl border border-[#D8D4C5] bg-white px-3.5 py-2.5 text-left text-xs font-medium text-[#244B43] transition-colors hover:border-[#244B43]/40 hover:bg-[#E2EEE6]"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              if (msg.role === "user") {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-[#244B43] px-3.5 py-2.5 text-xs leading-relaxed text-white shadow-sm">
                      {msg.text}
                    </div>
                  </div>
                );
              }

              if (msg.role === "error") {
                return (
                  <div key={msg.id} className="flex justify-start">
                    <div className="flex max-w-[90%] items-start gap-2 rounded-2xl rounded-bl-sm border border-[#B94A48]/30 bg-[#F2DFD3] px-3.5 py-2.5 text-xs text-[#1A2E29]">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B94A48]" />
                      <span>{msg.text}</span>
                    </div>
                  </div>
                );
              }

              return (
                <div key={msg.id} className="flex justify-start">
                  <div className="max-w-[92%] space-y-2 rounded-2xl rounded-bl-sm border border-[#D8D4C5] bg-white px-3.5 py-3 text-xs leading-relaxed text-[#1A2E29] shadow-sm">
                    <p className="whitespace-pre-wrap">{msg.text}</p>
                    {msg.response && (
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E4E0D3] pt-2 text-[10px] text-[#6E7F7A]">
                        <span className="inline-flex items-center gap-1 font-medium text-[#397F79]">
                          <Sparkles className="h-3 w-3" />
                          {msg.response.used_cloud_ai
                            ? msg.response.model_used || "Cloud AI"
                            : "Offline Retrieval"}
                        </span>
                        <span>
                          Sources:{" "}
                          {msg.response.sources
                            .map((s) => `#${s.report_id} (${s.report_date})`)
                            .join(", ") || "None"}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}

          {loading && (
            <div className="flex justify-start">
              <div className="rounded-2xl rounded-bl-sm border border-[#D8D4C5] bg-white px-3.5 py-2.5 text-xs text-[#6E7F7A]">
                Retrieving lab context…
              </div>
            </div>
          )}
        </div>

        {/* Bottom Composer */}
        <div className="border-t border-[#D8D4C5] bg-[#F3F0E5] p-4 space-y-2.5">
          <div className="flex items-center gap-2">
            <Cpu className="h-3.5 w-3.5 shrink-0 text-[#244B43]" />
            <select
              aria-label="Chat AI model"
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              className="flex-1 rounded-lg border border-[#D8D4C5] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#1A2E29]"
            >
              {availableModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          <label className="flex cursor-pointer items-start gap-2 text-[11px] leading-snug text-[#4A5D58]">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              className="mt-0.5 accent-[#244B43]"
            />
            <span>
              Allow Cloud AI synthesis on minimized retrieved records
              (unchecked = offline local retrieval)
            </span>
          </label>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendQuestion(input);
            }}
            className="flex items-center gap-2"
          >
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about your lab results…"
              className="flex-1 rounded-xl border border-[#D8D4C5] bg-white px-3.5 py-2.5 text-xs text-[#1A2E29] outline-none focus:border-[#244B43]"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              aria-label="Send message"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#244B43] text-white transition-colors hover:bg-[#1A3832] disabled:opacity-45"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>

          <p className="text-center text-[10px] text-[#6E7F7A]">
            Educational only — not a medical diagnosis.
          </p>
        </div>
      </aside>
    </>
  );
}
