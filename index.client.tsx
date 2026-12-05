import type { PluginClientContext } from "@getpaseo/plugin/client";
import { contributePills } from "./client/pills";
import { WorkspaceClocks, contributeWorkspaceBadge } from "./client/workspaces";

export default function contribute(client: PluginClientContext) {
  const workspaces = new WorkspaceClocks();
  const removeBadge = contributeWorkspaceBadge(client, workspaces);
  const removePills = contributePills(client, workspaces);
  return () => {
    removePills();
    removeBadge();
  };
}
