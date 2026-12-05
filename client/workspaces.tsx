import { useCallback, useSyncExternalStore } from "react";
import type { PluginClientContext, PluginWorkspaceRowBadgeItemProps } from "@getpaseo/plugin/client";
import { WorkspaceRowBadge } from "@getpaseo/plugin/client/react-native";

// Minutes left on each workspace's soonest-expiring warm cache. Fed by the
// pill tracker, which already holds every Claude agent's clock; read by the
// sidebar badge.
export class WorkspaceClocks {
  private minutes = new Map<string, number>();
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  get = (workspaceId: string) => this.minutes.get(workspaceId) ?? null;

  // Replaces every value at once; notifies only when something changed.
  set(next: Map<string, number>) {
    const same = next.size === this.minutes.size && [...next].every(([k, v]) => this.minutes.get(k) === v);
    if (same) return;
    this.minutes = next;
    this.listeners.forEach((l) => l());
  }
}

export function contributeWorkspaceBadge(client: PluginClientContext, clocks: WorkspaceClocks) {
  function CacheClockBadge({ workspaceId }: PluginWorkspaceRowBadgeItemProps) {
    const read = useCallback(() => clocks.get(workspaceId), [workspaceId]);
    const minutes = useSyncExternalStore(clocks.subscribe, read, read);
    if (minutes === null) return null;
    return (
      <WorkspaceRowBadge
        icon="Clock"
        label={`${minutes}m`}
        tone={minutes <= 5 ? "warning" : "muted"}
        accessibilityLabel={`Prompt cache warm, about ${minutes} min left on the soonest agent.`}
      />
    );
  }
  return client.addWorkspaceRowBadgeItem({ id: "cache-clock", title: "Cache clock", icon: "Clock", Component: CacheClockBadge });
}
