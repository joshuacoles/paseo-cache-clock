import type { PluginButton, PluginButtonIconProps, PluginButtonRegistration, PluginClientContext } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/react-native";
import { readCacheRpc, type CacheRead } from "../shared/cache";
import { clockLabel, clockOf, clockTitle, isClaude, isLive, sessionIdOf, summarize as summarizeClocks, urgencyOf, type Clock, type PaseoAgent, type WorkspaceClock } from "./clock";
import type { WorkspaceClocks } from "./workspaces";

// This plugin typechecks without the DOM library. Declare only what this module uses.
declare function setInterval(handler: () => void, ms: number): number;
declare function clearInterval(id: number): void;
declare const console: { error(...args: unknown[]): void };

type Pill = { agent: PaseoAgent; read?: CacheRead; handle: PluginButtonRegistration; shown: string };

const WarmIcon = ({ size, color }: PluginButtonIconProps) => <Icon name="Clock" size={size} color={color} />;
const SoonIcon = ({ size, theme }: PluginButtonIconProps) => <Icon name="Clock" size={size} color={theme.colors.statusWarning} />;
const ColdIcon = ({ size, theme }: PluginButtonIconProps) => <Icon name="Clock" size={size} color={theme.colors.statusDanger} />;
const LiveIcon = ({ size, theme }: PluginButtonIconProps) => <Icon name="Activity" size={size} color={theme.colors.statusSuccess} />;

// Green while running, plain while warm, amber when close to expiry, red
// when about to expire or cold.
function iconOf(c: Clock) {
  if (c.kind === "live") return LiveIcon;
  if (c.kind !== "warm") return ColdIcon;
  const urgency = urgencyOf(c.minutesLeft);
  return urgency === "ok" ? WarmIcon : urgency === "soon" ? SoonIcon : ColdIcon;
}

function face(agent: PaseoAgent, read: CacheRead | undefined) {
  const c = clockOf(agent, read);
  const button = {
    title: clockTitle(c),
    label: clockLabel(c),
    icon: iconOf(c),
    visible: c.kind !== "hidden",
  } satisfies Partial<PluginButton>;
  return { button, shown: `${c.kind}|${button.title}|${c.kind === "warm" ? urgencyOf(c.minutesLeft) : ""}` };
}

// One composer pill per Claude agent, driven by the agent list subscription.
// The cache only changes while a turn runs, so its state is read from the
// daemon when a pill appears and each time a turn ends. A one-second tick
// redraws the countdown locally.
export function contributePills(client: PluginClientContext, workspaces: WorkspaceClocks): () => void {
  const pills = new Map<string, Pill>();
  const lifetime = new AbortController();

  const draw = (pill: Pill) => {
    const { button, shown } = face(pill.agent, pill.read);
    if (shown === pill.shown) return;
    pill.shown = shown;
    pill.handle.update(button);
  };

  const read = (pill: Pill) => {
    const sessionId = sessionIdOf(pill.agent);
    if (!sessionId) return;
    client.rpc(readCacheRpc, { sessionId }).then(
      (read) => { if (pills.get(pill.agent.id) === pill) { pill.read = read; draw(pill); } },
      (error) => console.error("cache-clock: read failed", error),
    );
  };

  const remove = (id: string) => {
    pills.get(id)?.handle.remove();
    pills.delete(id);
  };

  const register = (agent: PaseoAgent) => {
    if (lifetime.signal.aborted) return;
    if (pills.get(agent.id)?.agent.workspaceId !== agent.workspaceId) remove(agent.id);
    if (!isClaude(agent) || !agent.workspaceId) return remove(agent.id);
    const existing = pills.get(agent.id);
    if (existing) {
      const turnEnded = isLive(existing.agent) && !isLive(agent);
      const resumed = sessionIdOf(existing.agent) !== sessionIdOf(agent);
      existing.agent = agent;
      if (turnEnded || resumed) read(existing);
      return draw(existing);
    }
    const { button, shown } = face(agent, undefined);
    const created: Pill = {
      agent,
      shown,
      handle: client.addComposerPill({
        id: "cache-clock",
        workspaceId: agent.workspaceId,
        agentId: agent.id,
        button: { ...button, behavior: { kind: "action", onPress: () => {} } },
      }),
    };
    pills.set(agent.id, created);
    read(created);
  };

  const removeAll = () => {
    for (const id of [...pills.keys()]) remove(id);
  };

  // Delivers existing agents, then updates, and a fresh snapshot after a reconnect.
  void client.paseo.agents
    .list({ subscribe: {}, signal: lifetime.signal })
    .then(({ subscription }) => {
      subscription.subscribe({
        snapshot: ({ entries }) => {
          removeAll();
          for (const { agent } of entries) register(agent);
        },
        update: (message) => {
          if (message.type !== "agent_update") return;
          const update = message.payload;
          if (update.kind === "upsert") return register(update.agent);
          remove(update.agentId);
        },
      });
    })
    .catch((error) => {
      if (!lifetime.signal.aborted) console.error("cache-clock: agent subscription failed", error);
    });

  // The soonest warm clock per workspace, for the sidebar badge.
  const summarize = () => {
    const byWorkspace = new Map<string, Clock[]>();
    const now = Date.now();
    for (const { agent, read } of pills.values()) {
      if (!agent.workspaceId) continue;
      const list = byWorkspace.get(agent.workspaceId) ?? [];
      list.push(clockOf(agent, read, now));
      byWorkspace.set(agent.workspaceId, list);
    }
    const next = new Map<string, WorkspaceClock>();
    for (const [id, clocks] of byWorkspace) {
      const summary = summarizeClocks(clocks);
      if (summary.live || summary.minutesLeft !== null) next.set(id, summary);
    }
    workspaces.set(next);
  };

  const tick = setInterval(() => { pills.forEach(draw); summarize(); }, 1_000);
  return () => {
    lifetime.abort();
    clearInterval(tick);
    removeAll();
  };
}
