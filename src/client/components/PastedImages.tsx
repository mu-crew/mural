import { type ClipboardEvent, useState } from "react";
import {
  extractPastedImages,
  hasPastedImage,
  MAX_PASTED_IMAGES,
  type PastedImage,
} from "../lib/clipboard";

/** Markdown refs appended to the message body for each attached image. */
export function withImageRefs(text: string, images: PastedImage[]): string {
  if (images.length === 0) return text;
  const refs = images.map((i) => `![${i.name}](${i.dataUrl})`).join("\n");
  return text.trim() ? `${text}\n\n${refs}` : refs;
}

/** Image paste handling for a textarea; plain-text paste stays native. */
export function usePastedImages() {
  const [images, setImages] = useState<PastedImage[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const onPaste = (e: ClipboardEvent<HTMLElement>) => {
    const dt = e.clipboardData;
    if (!hasPastedImage(dt)) return;
    // Mixed text+image paste keeps the native text paste.
    if (!dt.getData("text/plain")) e.preventDefault();
    void extractPastedImages(dt, MAX_PASTED_IMAGES - images.length).then((got) => {
      setNotice(got.notice);
      if (got.images.length)
        setImages((cur) => [...cur, ...got.images].slice(0, MAX_PASTED_IMAGES));
    });
  };
  return {
    images,
    notice,
    onPaste,
    clear: () => {
      setImages([]);
      setNotice(null);
    },
    /** Put back images (e.g. after "Abort & edit"), respecting the attachment limit. */
    restore: (imgs: PastedImage[]) =>
      setImages((cur) => [...imgs, ...cur].slice(0, MAX_PASTED_IMAGES)),
    remove: (i: number) => setImages((c) => c.filter((_, j) => j !== i)),
  };
}

export function PastedImagePills({
  images,
  onRemove,
  notice,
}: {
  images: PastedImage[];
  onRemove: (index: number) => void;
  notice?: string | null;
}) {
  if (images.length === 0 && !notice) return null;
  return (
    <>
      {notice && (
        <div role="alert" data-paste-notice className="mb-1 text-xs text-yellow-400">
          {notice}
        </div>
      )}
      <ul data-pasted-images className="mb-1 flex flex-wrap gap-1">
        {images.map((img, i) => (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: positional, removable
            key={i}
            data-pasted-image={img.name}
            className="flex items-center gap-1 rounded-full border border-zinc-700 bg-zinc-800 py-0.5 pr-1 pl-0.5 text-xs text-zinc-300"
          >
            <img src={img.dataUrl} alt="" className="h-5 w-5 rounded-full object-cover" />
            <span className="max-w-[10rem] truncate">{img.name}</span>
            <button
              type="button"
              aria-label={`Remove ${img.name}`}
              onClick={() => onRemove(i)}
              className="px-1 text-zinc-500 hover:text-red-400"
            >
              ×
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
