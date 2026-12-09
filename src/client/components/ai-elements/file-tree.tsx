import type { ReactNode } from "react";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";

export interface FileTreeItem {
  /** Flat, "/"-separated path. */
  path: string;
  /** Right-aligned content: status badge, +/- stats… */
  trailing?: ReactNode;
  /** Leading icon/glyph. */
  icon?: ReactNode;
  /** Extra attributes for the file button (e.g. `data-file`). */
  attrs?: Record<string, string>;
  title?: string | undefined;
}

interface Dir {
  name: string;
  path: string;
  dirs: Dir[];
  files: { name: string; item: FileTreeItem }[];
}

export function buildFileTree(items: FileTreeItem[]): Dir {
  const root: Dir = { name: "", path: "", dirs: [], files: [] };
  for (const item of items) {
    const parts = item.path.split("/").filter(Boolean);
    const name = parts.pop() ?? item.path;
    let cur = root;
    for (const p of parts) {
      const path = cur.path ? `${cur.path}/${p}` : p;
      let next = cur.dirs.find((d) => d.name === p);
      if (!next) {
        next = { name: p, path, dirs: [], files: [] };
        cur.dirs.push(next);
      }
      cur = next;
    }
    cur.files.push({ name, item });
  }
  return root;
}

function FileRow({
  item,
  name,
  selected,
  onSelect,
  flat,
}: {
  item: FileTreeItem;
  name: string;
  selected?: string | undefined;
  onSelect?: ((path: string) => void) | undefined;
  flat: boolean;
}) {
  return (
    <button
      type="button"
      data-tree-file={item.path}
      {...item.attrs}
      title={item.title ?? item.path}
      aria-current={item.path === selected}
      onClick={() => onSelect?.(item.path)}
      className={`flex w-full items-center gap-1.5 rounded px-1 py-0.5 text-left hover:bg-zinc-800 ${item.path === selected ? "bg-zinc-800" : ""}`}
    >
      {item.icon}
      <span className="min-w-0 flex-1 truncate text-zinc-200">{flat ? item.path : name}</span>
      {item.trailing}
    </button>
  );
}

function DirNode(props: {
  dir: Dir;
  selected?: string | undefined;
  onSelect?: ((path: string) => void) | undefined;
}) {
  const { dir, selected, onSelect } = props;
  return (
    <Collapsible defaultOpen data-tree-folder={dir.path}>
      <CollapsibleTrigger className="flex w-full items-center gap-1 rounded px-1 py-0.5 text-zinc-400 hover:bg-zinc-800">
        <span aria-hidden="true">▾</span>
        <span className="truncate">{dir.name}/</span>
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <div className="ml-3 border-l border-zinc-800 pl-1">
          <Children dir={dir} selected={selected} onSelect={onSelect} />
        </div>
      </CollapsiblePanel>
    </Collapsible>
  );
}

function Children(props: {
  dir: Dir;
  selected?: string | undefined;
  onSelect?: ((path: string) => void) | undefined;
}) {
  const { dir, selected, onSelect } = props;
  return (
    <>
      {dir.dirs.map((d) => (
        <DirNode key={d.path} dir={d} selected={selected} onSelect={onSelect} />
      ))}
      {dir.files.map((f) => (
        <FileRow
          key={f.item.path}
          item={f.item}
          name={f.name}
          selected={selected}
          onSelect={onSelect}
          flat={false}
        />
      ))}
    </>
  );
}

/** AI Elements "File Tree": collapsible folders from flat paths; a single file renders flat. */
export function FileTree({
  items,
  selected,
  onSelect,
  className = "",
  ...rest
}: {
  items: FileTreeItem[];
  selected?: string | undefined;
  onSelect?: ((path: string) => void) | undefined;
  className?: string;
} & Record<`data-${string}`, string | boolean | undefined>) {
  const only = items.length === 1 ? items[0] : undefined;
  return (
    <div data-file-tree role="tree" className={`space-y-0.5 text-xs ${className}`} {...rest}>
      {only ? (
        <FileRow item={only} name={only.path} selected={selected} onSelect={onSelect} flat />
      ) : (
        <Children dir={buildFileTree(items)} selected={selected} onSelect={onSelect} />
      )}
    </div>
  );
}
