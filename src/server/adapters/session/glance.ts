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

/** Pane-only tree: no nodes, just the (ANSI-stripped) glance text. */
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
    if (glance !== undefined) tree.fallbackGlance = stripAnsi(glance);
    if (degraded?.length) tree.degraded = degraded;
    return tree;
  }
}
