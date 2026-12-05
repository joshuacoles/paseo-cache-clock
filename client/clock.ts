import type { PaseoAgent } from "@getpaseo/client";
import type { CacheRead } from "../shared/cache";

export type { PaseoAgent };

// Mirrors Claude Code's own prompt cache clock: minutes left while warm, red
// when cold, nothing when unknown. Paseo pills always carry text, so cold
// reads "cold" where Claude Code shows a bare red clock.
export type Clock =
  | { kind: "hidden" }
  | { kind: "live" }
  | { kind: "warm"; minutesLeft: number }
  | { kind: "cold"; reason: "expired"; idleMs: number }
  | { kind: "cold"; reason: "compacted" | "model" };

export const isClaude = (agent: PaseoAgent) =>
  agent.provider.split("/")[0] === "claude" && agent.status !== "closed" && !agent.archivedAt;

export const isLive = (agent: PaseoAgent) => agent.status === "running" || agent.status === "initializing";

export const sessionIdOf = (agent: PaseoAgent) =>
  agent.runtimeInfo?.sessionId ?? agent.persistence?.sessionId ?? null;

export function clockOf(agent: PaseoAgent, read: CacheRead | undefined, now = Date.now()): Clock {
  // A running turn rewrites the cache on every request.
  if (isLive(agent)) return { kind: "live" };
  if (!read) return { kind: "hidden" };
  if (read === "compacted") return { kind: "cold", reason: "compacted" };
  // Caches are per model: after a model switch the next request starts cold.
  const model = agent.runtimeInfo?.model ?? agent.model;
  if (model && model !== read.model) return { kind: "cold", reason: "model" };
  const touched = Date.parse(read.touchedAt);
  const msLeft = touched + read.ttlMs - now;
  if (msLeft > 0) return { kind: "warm", minutesLeft: Math.ceil(msLeft / 60_000) };
  return { kind: "cold", reason: "expired", idleMs: now - touched };
}

export const clockLabel = (c: Clock) => (c.kind === "warm" ? `${c.minutesLeft}m` : c.kind === "live" ? "live" : "cold");

// How close a warm cache is to expiring.
export const SOON_MINUTES = 20;
export const CRITICAL_MINUTES = 10;
export type Urgency = "ok" | "soon" | "critical";
export const urgencyOf = (minutesLeft: number): Urgency =>
  minutesLeft <= CRITICAL_MINUTES ? "critical" : minutesLeft <= SOON_MINUTES ? "soon" : "ok";

// Hover text, worded as in Claude Code.
export function clockTitle(c: Clock): string {
  if (c.kind === "warm") return `Prompt cache warm, about ${c.minutesLeft} min left.`;
  if (c.kind === "live") return "Agent is running; each request refreshes the prompt cache.";
  if (c.kind === "hidden") return "Prompt cache clock";
  switch (c.reason) {
    case "compacted": return "Prompt cache does not cover the compacted conversation.";
    case "model": return "Prompt cache does not cover the current model.";
    case "expired": return `Prompt cache likely expired (idle ${idle(c.idleMs)}).`;
  }
}

function idle(ms: number): string {
  const m = Math.max(0, Math.floor(ms / 60_000));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h ${m % 60}m` : `${Math.floor(h / 24)}d ${h % 24}h`;
}

// A workspace's summary: whether any agent is running, and the soonest-
// expiring warm clock among its idle agents. Cold and unknown clocks are left
// out, so a workspace whose agents are all cold and idle shows nothing.
export type WorkspaceClock = { live: boolean; minutesLeft: number | null };

export function summarize(clocks: Iterable<Clock>): WorkspaceClock {
  let live = false;
  let min: number | null = null;
  for (const c of clocks) {
    if (c.kind === "live") live = true;
    if (c.kind === "warm" && (min === null || c.minutesLeft < min)) min = c.minutesLeft;
  }
  return { live, minutesLeft: min };
}
