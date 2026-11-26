import type { TurnNode } from "../../shared/types";

export const MAX_PASTED_IMAGE_BYTES = 5 * 1024 * 1024;

function execCopy(text: string): boolean {
  if (typeof document === "undefined") return false;
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none";
  const prev = document.activeElement as HTMLElement | null;
  document.body.appendChild(ta);
  try {
    ta.select();
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    ta.remove();
    prev?.focus?.();
  }
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the legacy path
  }
  return execCopy(text);
}

async function toPng(blob: Blob): Promise<Blob> {
  if (blob.type === "image/png") return blob;
  const bmp = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  canvas.getContext("2d")?.drawImage(bmp, 0, 0);
  return await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("png encode failed"))), "image/png"),
  );
}

/** Copy an image as PNG where ClipboardItem is supported; otherwise copy its URL. */
export async function copyImageFromUrl(url: string): Promise<boolean> {
  try {
    if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`fetch ${res.status}`);
      const png = await toPng(await res.blob());
      await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
      return true;
    }
  } catch {
    // fall back to copying the URL
  }
  return copyText(url);
}

function fence(body: string, lang = ""): string {
  const longest = Math.max(2, ...[...body.matchAll(/`+/g)].map((m) => m[0].length));
  const f = "`".repeat(longest + 1);
  return `${f}${lang}\n${body.replace(/\n$/, "")}\n${f}`;
}

/** Clean Markdown for one turn: prose, tool summaries, diffs, image/artifact refs. */
export function formatTurnForCopy(node: TurnNode): string {
  const parts: string[] = [];
  if (node.text.trim()) parts.push(node.text.trim());
  for (const img of node.images ?? []) {
    parts.push(`![${img.alt ?? "image"}](${img.src ?? img.blobId ?? ""})`);
  }
  for (const a of node.htmlArtifacts ?? []) parts.push(`_HTML artifact: ${a.title ?? "untitled"}_`);
  for (const tc of node.toolCalls) {
    const flag = tc.isError ? " (error)" : "";
    parts.push(`**${tc.name}**${tc.summary ? ` ${tc.summary}` : ""}${flag}`);
    for (const d of tc.diffs ?? []) parts.push(`${d.path}\n${fence(d.hunks, "diff")}`);
    if (tc.isError && tc.output?.trim()) parts.push(fence(tc.output));
  }
  return parts.join("\n\n");
}

export interface PastedImage {
  name: string;
  mimeType: string;
  dataUrl: string;
}

async function readDataUrl(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return `data:${file.type};base64,${btoa(bin)}`;
}

export async function extractPastedImages(dt: DataTransfer | null): Promise<PastedImage[]> {
  if (!dt) return [];
  const out: PastedImage[] = [];
  const files = [...(dt.files ?? [])];
  for (const [i, file] of files.entries()) {
    if (!file.type.startsWith("image/") || file.size > MAX_PASTED_IMAGE_BYTES) continue;
    try {
      out.push({
        name: file.name || `pasted-${i + 1}.${file.type.split("/")[1] || "png"}`,
        mimeType: file.type,
        dataUrl: await readDataUrl(file),
      });
    } catch {
      // skip unreadable file
    }
  }
  return out;
}
