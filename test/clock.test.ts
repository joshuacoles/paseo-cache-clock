import { clockOf, summarize, urgencyOf } from "../client/clock.ts";
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(ok ? "PASS" : "FAIL", name, ok ? "" : `got=${JSON.stringify(got)} want=${JSON.stringify(want)}`);
  if (!ok) process.exitCode = 1;
};
const agent = (status: string) => ({ provider: "claude", status, model: "m" }) as any;
const now = Date.parse("2026-01-01T01:00:00Z");
const read = (minsAgo: number, ttlMin = 60) => ({ touchedAt: new Date(now - minsAgo * 60_000).toISOString(), ttlMs: ttlMin * 60_000, model: "m" });

eq("running is live", clockOf(agent("running"), read(10), now), { kind: "live" });
eq("running before first read is live", clockOf(agent("running"), undefined, now), { kind: "live" });
eq("running after compaction is live", clockOf(agent("running"), "compacted", now), { kind: "live" });
eq("idle warm", clockOf(agent("idle"), read(10), now), { kind: "warm", minutesLeft: 50 });
eq("idle unread is hidden", clockOf(agent("idle"), undefined, now), { kind: "hidden" });

eq("urgency ok at 21", urgencyOf(21), "ok");
eq("urgency soon at 20", urgencyOf(20), "soon");
eq("urgency soon at 11", urgencyOf(11), "soon");
eq("urgency critical at 10", urgencyOf(10), "critical");

eq("summary: soonest idle warm, cold excluded", summarize([
  { kind: "warm", minutesLeft: 40 }, { kind: "warm", minutesLeft: 12 }, { kind: "cold", reason: "compacted" }, { kind: "hidden" },
]), { live: false, minutesLeft: 12 });
eq("summary: live plus idle warm", summarize([{ kind: "live" }, { kind: "warm", minutesLeft: 30 }]), { live: true, minutesLeft: 30 });
eq("summary: live only", summarize([{ kind: "live" }, { kind: "cold", reason: "model" }]), { live: true, minutesLeft: null });
eq("summary: all cold", summarize([{ kind: "cold", reason: "expired", idleMs: 1 }]), { live: false, minutesLeft: null });
