// Pure analysis functions: no DOM. Shared by the app and the tests.

export const TEMPO = [
  { id: "fast", label: "Fast hit", test: (p) => p !== null && p <= 35, hint: "plant by 0:35" },
  { id: "default", label: "Default", test: (p) => p !== null && p > 35 && p <= 65, hint: "plant 0:35–1:05" },
  { id: "late", label: "Late exec", test: (p) => p !== null && p > 65, hint: "plant after 1:05" },
  { id: "noplant", label: "No plant", test: (p) => p === null, hint: "round ends without a plant" },
];

export const ROLES = {
  controller: ["astra", "brimstone", "clove", "harbor", "omen", "viper"],
  duelist: ["iso", "jett", "neon", "phoenix", "raze", "reyna", "waylay", "yoru"],
  initiator: ["breach", "fade", "gekko", "kayo", "skye", "sova", "tejo"],
  sentinel: ["chamber", "cypher", "deadlock", "killjoy", "sage", "veto", "vyse"],
};
const ROLE_OF = Object.fromEntries(Object.entries(ROLES).flatMap(([r, as]) => as.map((a) => [a, r])));
export const roleOf = (agent) => ROLE_OF[agent] || "other";

export const titleCase = (s) =>
  (s || "?").replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).replace("Kayo", "KAY/O");

export function applyFilters(rounds, f) {
  return rounds.filter(
    (r) =>
      (!f.map || r.map === f.map) &&
      (!f.side || r.side === f.side) &&
      (!f.opp || r.oppId === f.opp) &&
      (!f.event || r.event === f.event) &&
      (!f.patch || r.patch === f.patch) &&
      (!f.agent || (r.comp && r.comp.includes(f.agent)))
  );
}

export function tempoOf(round) {
  const p = round.plant ? round.plant[0] : null;
  return TEMPO.find((t) => t.test(p)).id;
}

// Groups of rounds. Attack: tempo (+ site when one map is chosen). Defense: where the opponent planted.
export function groupRounds(rounds, { map, side, siteNames = [] }) {
  const groups = new Map();
  for (const r of rounds) {
    let key, label, hint;
    const site = r.plant && r.plant[1] !== null ? siteNames[r.plant[1]] : null;
    if (side === "def") {
      key = site ? `site:${r.plant[1]}` : "noplant";
      label = site ? `They plant ${site}` : "No plant against them";
      hint = site ? "opponent planted here" : "opponent never planted";
    } else {
      const t = TEMPO.find((x) => x.id === tempoOf(r));
      const useSite = map && site && t.id !== "noplant";
      key = useSite ? `${t.id}:${r.plant[1]}` : t.id;
      label = useSite ? `${t.label} · ${site}` : t.label;
      hint = t.hint;
    }
    if (!groups.has(key)) groups.set(key, { key, label, hint, rounds: [] });
    groups.get(key).rounds.push(r);
  }
  const total = rounds.length;
  return [...groups.values()]
    .map((g) => ({
      ...g,
      n: g.rounds.length,
      share: total ? g.rounds.length / total : 0,
      winRate: g.rounds.filter((r) => r.won).length / g.rounds.length,
      matches: new Set(g.rounds.map((r) => r.sid)).size,
    }))
    .sort((a, b) => b.n - a.n);
}

export const evidenceStrength = (n) => (n >= 20 ? "solid" : n >= 10 ? "fair" : "thin");

// Most repeated utility spot for each (agent, ability) inside a time window.
// A spot counts once per round. Returns cards sorted by how often it happens.
export function findHabits(rounds, { window = [0, 20], radius = 450, minRate = 0.5, minCount = 5 } = {}) {
  const byKey = new Map();
  rounds.forEach((r, ri) => {
    for (const [t, agent, ability, x, y] of r.casts) {
      if (t < window[0] || t > window[1] || x === null || !agent) continue;
      const k = `${agent}|${ability}`;
      if (!byKey.has(k)) byKey.set(k, []);
      byKey.get(k).push({ x, y, ri, t });
    }
  });
  const r2 = radius * radius;
  const habits = [];
  for (const [k, pts] of byKey) {
    const roundsWithKey = new Set(pts.map((p) => p.ri));
    if (roundsWithKey.size < minCount) continue;
    let best = null;
    for (const c of pts) {
      const hit = new Set();
      for (const p of pts) if ((p.x - c.x) ** 2 + (p.y - c.y) ** 2 <= r2) hit.add(p.ri);
      if (!best || hit.size > best.hit.size) best = { c, hit };
    }
    const inZone = pts.filter((p) => best.hit.has(p.ri) && (p.x - best.c.x) ** 2 + (p.y - best.c.y) ** 2 <= r2);
    const cx = Math.round(inZone.reduce((s, p) => s + p.x, 0) / inZone.length);
    const cy = Math.round(inZone.reduce((s, p) => s + p.y, 0) / inZone.length);
    const times = inZone.map((p) => p.t).sort((a, b) => a - b);
    const used = [...best.hit].map((i) => rounds[i]);
    const rate = best.hit.size / rounds.length;
    if (rate < minRate || best.hit.size < minCount) continue;
    const [agent, ability] = k.split("|");
    habits.push({
      agent, ability, x: cx, y: cy, radius,
      count: best.hit.size, n: rounds.length, rate,
      matches: new Set(used.map((r) => r.sid)).size,
      medianT: times[Math.floor(times.length / 2)],
      winRate: used.filter((r) => r.won).length / used.length,
      evidence: used,
    });
  }
  return habits.sort((a, b) => b.rate - a.rate || b.n - a.n);
}

export function habitSentence(team, group, h, side, where = "") {
  const pct = Math.round(h.rate * 100);
  const when = h.medianT < 0 ? "before the barrier drops" : `around ${fmtT(h.medianT)}`;
  const label = group.label;
  let scope;
  if (side !== "def") scope = `${label} rounds`;
  else if (label.startsWith("They plant ")) scope = `defense rounds where opponents plant ${label.slice(11)}`;
  else if (label === "No plant against them") scope = "defense rounds with no plant";
  else scope = `${label} rounds`;
  return `${team} ${titleCase(h.agent)} uses ${titleCase(h.ability)} from the marked spot ${when} in ${pct}% of ${scope}${where}`;
}

export const fmtT = (t) => {
  const s = Math.max(0, Math.round(t));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

// Operator profile: who holds the Op, how often it gets a kill, and where from.
export function operatorProfile(rounds, players) {
  const per = new Map();
  for (const r of rounds) {
    for (const [, mine, weapon, x, y, killer] of r.kills) {
      if (!mine || weapon !== "operator") continue;
      if (!per.has(killer)) per.set(killer, { player: players[killer] || killer, kills: 0, rounds: new Set(), spots: [] });
      const p = per.get(killer);
      p.kills += 1;
      p.rounds.add(`${r.game}:${r.n}`);
      if (x !== null) p.spots.push([x, y]);
    }
  }
  return [...per.values()]
    .map((p) => ({ ...p, roundsWithKill: p.rounds.size, perRound: p.rounds.size / rounds.length }))
    .sort((a, b) => b.kills - a.kills);
}
