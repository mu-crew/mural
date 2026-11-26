import type { ConversationTree, SessionBinding } from "../../../shared/types.js";

const ESC = String.fromCharCode(0x1b);
const BEL = String.fromCharCode(0x07);
const ANSI = new RegExp(
  `${ESC}\\[[0-9;?]*[ -/]*[@-~]|${ESC}\\][^${BEL}${ESC}]*(?:${BEL}|${ESC}\\\\)|${ESC}[@-Z\\\\-_]`,
  "g",
);

export function stripAnsi(s: string): string {
  return s.replace(ANSI, "");
}

/** Preserve ANSI SGR color/style codes (`ESC[...m`) while stripping cursor/OSC/control escapes. */
export function keepSgrOnly(s: string): string {
  return s.replace(ANSI, (m) => (m.startsWith(`${ESC}[`) && m.endsWith("m") ? m : ""));
}

/** Pane-only tree: no nodes, just the glance text (preserving SGR color codes for AnsiText). */
export class GlanceFallbackReader {
  read(binding: SessionBinding, glance?: string, degraded?: string[]): ConversationTree {
    const tree: ConversationTree = {
      sessionKey: binding.sessionKey,
      harness: binding.harness,
      capability: "pane_only",
      resolution: binding.resolution,
      rootIds: [],
      activeLeafId: null,
      nodes: {},
      branchPoints: [],
    };
    if (glance !== undefined) tree.fallbackGlance = keepSgrOnly(glance);
    if (degraded?.length) tree.degraded = degraded;
    return tree;
  }
}
