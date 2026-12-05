import { useCallback, useSyncExternalStore } from "react";
import type { PluginClientContext, PluginWorkspaceRowBadgeItemProps } from "@getpaseo/plugin/client";
import { WorkspaceRowBadge } from "@getpaseo/plugin/client/react-native";
import { urgencyOf, type WorkspaceClock } from "./clock";

// Each workspace's clock summary. Fed by the pill tracker, which already
// holds every Claude agent's clock; read by the sidebar badge.
export class WorkspaceClocks {
  private clocks = new Map<string, WorkspaceClock>();
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  get = (workspaceId: string) => this.clocks.get(workspaceId) ?? null;

  // Replaces every value at once; notifies only when something changed.
  // Unchanged entries keep their identity so useSyncExternalStore stays quiet.
  set(next: Map<string, WorkspaceClock>) {
    let changed = next.size !== this.clocks.size;
    for (const [id, clock] of next) {
      const prev = this.clocks.get(id);
      if (prev && prev.live === clock.live && prev.minutesLeft === clock.minutesLeft) next.set(id, prev);
      else changed = true;
    }
    if (!changed) return;
    this.clocks = next;
    this.listeners.forEach((l) => l());
  }
}

const TONE = { ok: "muted", soon: "warning", critical: "danger" } as const;

export function contributeWorkspaceBadge(client: PluginClientContext, clocks: WorkspaceClocks) {
  function CacheClockBadge({ workspaceId }: PluginWorkspaceRowBadgeItemProps) {
    const read = useCallback(() => clocks.get(workspaceId), [workspaceId]);
    const clock = useSyncExternalStore(clocks.subscribe, read, read);
    if (!clock) return null;
    const { live, minutesLeft } = clock;
    return (
      <>
        {live && <WorkspaceRowBadge icon="Activity" label="live" tone="success" accessibilityLabel="An agent is running; its prompt cache stays warm." />}
        {minutesLeft !== null && (
          <WorkspaceRowBadge
            icon="Clock"
            label={`${minutesLeft}m`}
            tone={TONE[urgencyOf(minutesLeft)]}
            accessibilityLabel={`Prompt cache warm, about ${minutesLeft} min left on the soonest idle agent.`}
          />
        )}
      </>
    );
  }
  return client.addWorkspaceRowBadgeItem({ id: "cache-clock", title: "Cache clock", icon: "Clock", Component: CacheClockBadge });
}
