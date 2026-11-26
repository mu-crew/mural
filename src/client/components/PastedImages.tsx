import { type ClipboardEvent, useState } from "react";
import { extractPastedImages, type PastedImage } from "../lib/clipboard";

/** Markdown refs appended to the message body for each attached image. */
export function withImageRefs(text: string, images: PastedImage[]): string {
  if (images.length === 0) return text;
  const refs = images.map((i) => `![${i.name}](${i.dataUrl})`).join("\n");
  return text.trim() ? `${text}\n\n${refs}` : refs;
}

/** Image paste handling for a textarea; plain-text paste stays native. */
export function usePastedImages() {
  const [images, setImages] = useState<PastedImage[]>([]);
  const onPaste = (e: ClipboardEvent<HTMLElement>) => {
    const items = [...(e.clipboardData?.items ?? [])];
    if (!items.some((i) => i.kind === "file" && i.type.startsWith("image/"))) return;
    e.preventDefault();
    void extractPastedImages(e.clipboardData).then((got) => {
      if (got.length) setImages((cur) => [...cur, ...got]);
    });
  };
  return {
    images,
    onPaste,
    clear: () => setImages([]),
    remove: (i: number) => setImages((c) => c.filter((_, j) => j !== i)),
  };
}

export function PastedImagePills({
  images,
  onRemove,
}: {
  images: PastedImage[];
  onRemove: (index: number) => void;
}) {
  if (images.length === 0) return null;
  return (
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
  );
}
