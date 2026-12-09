import { ArrowUp, Square } from "lucide-react";
import {
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  useLayoutEffect,
  useRef,
} from "react";
import type { PastedImage } from "../../lib/clipboard";
import { PastedImagePills } from "../PastedImages";
import { Button } from "../ui/button";

const MAX_HEIGHT_PX = 220;

/** True while an IME composition owns the key (Enter confirms a candidate, it is not a submit). */
export function isComposingKey(e: KeyboardEvent<HTMLElement>): boolean {
  return e.nativeEvent.isComposing || e.keyCode === 229;
}

export interface PromptInputProps {
  value: string;
  onChange: (value: string) => void;
  /** Enter (no Shift) or ⌘/Ctrl+Enter, outside IME composition and only when `canSubmit`. */
  onSubmit: () => void;
  /** Extra key handling (Escape ...) run for every non-composing key before submit handling. */
  onKeyDown?: ((e: KeyboardEvent<HTMLTextAreaElement>) => void) | undefined;
  onPaste?: ((e: ClipboardEvent<HTMLElement>) => void) | undefined;
  attachments?: PastedImage[];
  onRemoveAttachment?: (index: number) => void;
  attachmentNotice?: string | null | undefined;
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  readOnly?: boolean;
  /** Send is allowed (text or attachment present, not locked/busy). */
  canSubmit: boolean;
  /** A run is in progress: with nothing to send the button turns into Stop. */
  working?: boolean;
  onStop?: (() => void) | undefined;
  sendLabel?: string;
  sendTitle?: string | undefined;
  /** Footer controls (model selector, Jump, Abort ...) rendered left of the send button. */
  children?: ReactNode;
  /** Controls rendered just left of the send button (Jump, Abort ...). */
  trailing?: ReactNode;
  /** Replaces the textarea (e.g. the blocked-agent answer keys input). */
  field?: ReactNode;
  /** Replaces the send button (e.g. Answer). */
  action?: ReactNode;
  textareaRef?: Ref<HTMLTextAreaElement>;
  className?: string;
}

/** AI Elements PromptInput: auto-growing textarea, attachment pills, footer tools, Send/Stop. */
export function PromptInput({
  value,
  onChange,
  onSubmit,
  onKeyDown,
  onPaste,
  attachments = [],
  onRemoveAttachment,
  attachmentNotice,
  placeholder = "Message the agent…",
  ariaLabel = "Message",
  disabled = false,
  readOnly = false,
  canSubmit,
  working = false,
  onStop,
  sendLabel = "Send ↵",
  sendTitle,
  children,
  trailing,
  field,
  action,
  textareaRef,
  className,
}: PromptInputProps) {
  const inner = useRef<HTMLTextAreaElement | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measure whenever the text changes
  useLayoutEffect(() => {
    const el = inner.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT_PX)}px`;
  }, [value]);
  const setRefs = (el: HTMLTextAreaElement | null) => {
    inner.current = el;
    if (typeof textareaRef === "function") textareaRef(el);
    else if (textareaRef) textareaRef.current = el;
  };
  const stop = working && !canSubmit && !!onStop;
  return (
    <div data-prompt-input className={className}>
      <PastedImagePills
        images={attachments}
        onRemove={onRemoveAttachment ?? (() => {})}
        notice={attachmentNotice}
      />
      <div className="rounded-lg border border-zinc-700 bg-zinc-950 focus-within:border-sky-500/60">
        {field ?? (
          <textarea
            ref={setRefs}
            aria-label={ariaLabel}
            placeholder={placeholder}
            rows={2}
            value={value}
            disabled={disabled}
            readOnly={readOnly}
            onChange={(e) => onChange(e.target.value)}
            onPaste={onPaste}
            onKeyDown={(e) => {
              if (isComposingKey(e)) return;
              onKeyDown?.(e);
              if (e.defaultPrevented) return;
              if (e.key === "Enter" && !e.shiftKey && canSubmit) {
                e.preventDefault();
                onSubmit();
              }
            }}
            style={{ maxHeight: MAX_HEIGHT_PX }}
            className="w-full resize-none bg-transparent px-3 pt-2 pb-1 text-sm text-zinc-200 outline-none disabled:opacity-50"
          />
        )}
        <div className="flex flex-wrap items-center gap-1.5 border-t border-zinc-800/80 px-2 py-1.5">
          {children}
          <span className="ml-auto flex items-center gap-1.5">
            {trailing}
            {action ??
              (stop ? (
                <Button
                  data-action="stop"
                  variant="destructive"
                  size="sm"
                  aria-label="Stop"
                  onClick={onStop}
                >
                  <Square className="size-3" aria-hidden="true" /> Stop
                </Button>
              ) : (
                <button
                  type="button"
                  data-action="send"
                  disabled={!canSubmit}
                  onClick={onSubmit}
                  title={sendTitle}
                  className="inline-flex items-center gap-1 rounded bg-blue-600 px-3 py-0.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-40"
                >
                  <ArrowUp className="size-3" aria-hidden="true" />
                  {sendLabel}
                </button>
              ))}
          </span>
        </div>
      </div>
    </div>
  );
}
