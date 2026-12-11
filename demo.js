// Public demo page. Reads the aggregates written by tools/build_demo.mjs; no round events.
import { habitSentence, evidenceStrength, roleOf, titleCase, fmtT } from "./model.js";

const $ = (id) => document.getElementById(id);
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const COLORS = {};
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

const state = { index: null, team: null, side: "atk", map: "", group: "", window: "0,20", habit: null, showOp: false };

async function getJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
}

// "CCn" triplets -> [[cell, count]]
function decode(s) {
  const out = [];
  for (let i = 0; i + 2 < s.length; i += 3) out.push([B64.indexOf(s[i]) * 64 + B64.indexOf(s[i + 1]), B64.indexOf(s[i + 2])]);
  return out;
}
const nums = (s, len) => { const a = s ? s.split(",").map(Number) : []; while (a.length < len) a.push(0); return a; };

async function init() {
  for (const k of ["controller", "initiator", "duelist", "sentinel", "other", "kill", "death", "plant", "accent"]) COLORS[k] = css(`--${k}`);
  state.index = await getJSON("data/index.json");
  const p = new URLSearchParams(location.search);
  $("f-team").innerHTML = state.index.teams.map((t) => `<option value="${t.id}">${esc(t.name)} · ${t.series} matches</option>`).join("");
  $("f-team").value = state.index.teams.some((t) => t.id === p.get("team")) ? p.get("team") : state.index.teams[0].id;
  if (p.get("side") === "def") { state.side = "def"; state.window = "-40,0"; }
  state.map = p.get("map") || "";
  $("f-team").onchange = () => { state.map = ""; loadTeam(); };
  $("f-map").onchange = (e) => { state.map = e.target.value; reset(); render(); };
  $("f-side").onclick = (e) => {
    if (!e.target.dataset.v) return;
    state.side = e.target.dataset.v;
    state.window = state.side === "def" ? "-40,0" : "0,20";
    reset(); fillFilters(); render();
  };
  $("f-window").onchange = (e) => { state.window = e.target.value; state.habit = null; render(); };
  $("f-op").onchange = (e) => { state.showOp = e.target.checked; drawMap(); };
  await loadTeam();
}

const reset = () => { state.group = ""; state.habit = null; };

async function loadTeam() {
  state.team = await getJSON(`data/team/${$("f-team").value}.json`);
  reset(); fillFilters(); render();
}

function fillFilters() {
  const maps = Object.keys(state.team.views).filter((k) => k.startsWith(state.side + "|") && k !== state.side + "|")
    .map((k) => [k.split("|")[1], state.team.views[k].n]).sort((a, b) => b[1] - a[1]);
  if (state.map && !maps.some(([m]) => m === state.map)) state.map = "";
  $("f-map").innerHTML = [`<option value="">All maps</option>`]
    .concat(maps.map(([m, n]) => `<option value="${m}">${titleCase(m)} (${n})</option>`)).join("");
  $("f-map").value = state.map;
  $("f-window").value = state.window;
  for (const b of $("f-side").children) b.classList.toggle("on", b.dataset.v === state.side);
}

const view = () => state.team.views[`${state.side}|${state.map}`];
const panel = () => state.team.panels[`${state.side}|${state.map}|${state.group}|${state.window}`];
const groupObj = () => view().groups.find((g) => g.key === state.group);

function render() {
  renderGroups(); renderProfiles(); renderHabits(); renderOps(); drawMap(); renderEvidence();
}

function renderGroups() {
  const v = view(), sideWord = state.side === "atk" ? "attack" : "defense";
  $("groups-title").textContent = state.side === "atk" ? "Tempo groups" : "Where opponents plant on them";
  $("groups-sub").textContent = `${state.team.name}, ${v.n} ${sideWord} rounds` + (state.map ? "" : " · pick a map to split by site");
  $("groups").innerHTML = v.groups.map((g) => `
    <button class="group ${g.key === state.group ? "on" : ""}" data-k="${g.key}" title="${esc(g.hint)}">
      <div class="name">${esc(g.label)}</div>
      <div><span class="big">${Math.round(g.share * 100)}%</span> <span class="muted">of ${sideWord} rounds</span></div>
      <div class="bar"><i style="width:${(g.share * 100).toFixed(1)}%"></i></div>
      <div class="muted">n=${g.n} rounds · ${g.matches} matches · won ${Math.round(g.winRate * 100)}%
        <span class="badge ${evidenceStrength(g.n)}">${evidenceStrength(g.n)}</span></div>
    </button>`).join("");
  for (const el of $("groups").children) el.onclick = () => selectGroup(el.dataset.k);
}

function selectGroup(k) { state.group = state.group === k ? "" : k; state.habit = null; render(); }

// ---------- time profiles ----------
function renderProfiles() {
  const { bin, t0 } = state.index, v = view();
  const nb = (100 - t0) / bin;
  const X = (t) => ((t - t0) / (100 - t0)) * 100;
  $("axis").innerHTML = `<span></span><div class="ticks">${[0, 20, 40, 60, 80, 100].map((t) =>
    `<span style="left:${X(t)}%">${fmtT(t)}</span>`).join("")}</div><span></span>`;
  const rows = [{ key: "", label: state.side === "atk" ? "All attack rounds" : "All defense rounds", n: v.n, strip: v.all }].concat(v.groups);
  const prepared = rows.map((g) => {
    const ch = Object.fromEntries(Object.entries(g.strip.ch).map(([k, s]) => [k, nums(s, nb)]));
    const casts = ch.controller.map((_, i) => ["controller", "initiator", "duelist", "sentinel", "other"].reduce((s, k) => s + ch[k][i], 0));
    return { g, ch, casts };
  });
  const peak = Math.max(...prepared.flatMap((p) => p.casts.map((c) => c / p.g.n)), 0.01);
  $("profiles").innerHTML = prepared.map(({ g }) => `
    <div class="prof ${g.key === state.group ? "on" : ""}" data-k="${g.key}">
      <div class="lbl"><b>${esc(g.label)}</b></div><canvas></canvas><div class="n">n=${g.n}</div>
    </div>`).join("");
  [...$("profiles").children].forEach((row, i) => {
    const p = prepared[i];
    drawProfile(row.querySelector("canvas"), p, peak, nb);
    row.onclick = () => selectGroup(p.g.key);
    row.onmousemove = (e) => {
      const r = row.querySelector("canvas").getBoundingClientRect();
      const b = Math.min(nb - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * nb)));
      if (e.clientX < r.left || e.clientX > r.right) return tip(null);
      const a = t0 + b * bin, n = p.g.n, f = (x) => (x / n).toFixed(2);
      tip(e, `<b>${esc(p.g.label)}</b> · ${a < 0 ? "buy phase" : fmtT(a) + "–" + fmtT(a + bin)}<br>` +
        `${f(p.casts[b])} utility casts per round<br>${f(p.ch.kill[b])} kills · ${f(p.ch.death[b])} deaths per round<br>` +
        `plants in this slice: ${p.ch.plant[b]} of ${n} rounds`);
    };
    row.onmouseleave = () => tip(null);
  });
}

function drawProfile(cv, { g, ch }, peak, nb) {
  const dpr = window.devicePixelRatio || 1, w = cv.clientWidth || 500, h = 36;
  cv.width = w * dpr; cv.height = h * dpr;
  const c = cv.getContext("2d"); c.scale(dpr, dpr);
  const bw = w / nb, buyBins = -state.index.t0 / state.index.bin;
  c.fillStyle = "#0b0e13"; c.fillRect(0, 0, w, h);
  c.fillStyle = "#151b23"; c.fillRect(0, 0, buyBins * bw, h);
  const top = 5, mid = h - 6;
  for (let i = 0; i < nb; i++) {
    let y = mid;
    for (const k of ["controller", "initiator", "duelist", "sentinel", "other"]) {
      const hh = (ch[k][i] / g.n / peak) * (mid - top);
      c.fillStyle = COLORS[k]; c.fillRect(i * bw + 0.5, y - hh, bw - 1, hh); y -= hh;
    }
    const kill = Math.min(1, ch.kill[i] / g.n), death = Math.min(1, ch.death[i] / g.n), plant = ch.plant[i] / g.n;
    if (kill) { c.globalAlpha = 0.25 + 0.75 * kill; c.fillStyle = COLORS.kill; c.fillRect(i * bw + 0.5, 0, bw - 1, 3); }
    if (death) { c.globalAlpha = 0.25 + 0.75 * death; c.fillStyle = COLORS.death; c.fillRect(i * bw + 0.5, h - 3, bw - 1, 3); }
    if (plant) { c.globalAlpha = Math.min(1, 0.3 + plant * 2); c.fillStyle = COLORS.plant; c.fillRect(i * bw + bw / 2 - 1, top, 2, mid - top); }
    c.globalAlpha = 1;
  }
}

// ---------- habits, ops, evidence ----------
function renderHabits() {
  const p = panel();
  const g = groupObj() || { label: state.side === "atk" ? "all attack" : "all defense", n: p?.n || 0 };
  if (!p || !p.n) { $("habits").innerHTML = `<div class="empty">No rounds to read.</div>`; return; }
  const scope = !state.map ? ` on ${titleCase(p.map)}` : "";
  if (!p.habits.length) {
    $("habits").innerHTML = `<div class="empty">No spot repeats in half the rounds${scope} (n=${p.n}). Try another window or group.</div>`;
    return;
  }
  $("habits").innerHTML = p.habits.map((h, i) => `
    <div class="habit ${state.habit === i ? "on" : ""}" data-i="${i}" style="border-left-color:${COLORS[roleOf(h.agent)]}">
      <div class="s">${esc(habitSentence(state.team.name, g, h, state.side, scope))}.</div>
      <div class="meta">
        <span class="pct">${Math.round(h.rate * 100)}%</span>
        <span>${h.count} of ${h.n} rounds · ${h.matches} matches</span>
        <span>spot (${h.x}, ${h.y})</span>
        <span>those rounds won ${Math.round(h.winRate * 100)}%</span>
        <span class="badge ${evidenceStrength(h.count)}">${evidenceStrength(h.count)}</span>
      </div>
    </div>`).join("");
  for (const el of $("habits").children) {
    el.onclick = () => { const i = +el.dataset.i; state.habit = state.habit === i ? null : i; renderHabits(); drawMap(); renderEvidence(); };
  }
}

function renderOps() {
  const p = panel();
  $("op-sub").textContent = p ? `${titleCase(p.map)}, ${p.n} rounds in view` : "";
  if (!p || !p.ops.length) { $("ops").innerHTML = `<div class="empty">No Operator kills in these rounds.</div>`; return; }
  $("ops").innerHTML = `<table><tr><th>Player</th><th class="num">Op kills</th><th class="num">Rounds with an Op kill</th></tr>` +
    p.ops.map((o) => `<tr><td>${esc(o.player)}</td><td class="num">${o.kills}</td>
      <td class="num">${o.roundsWithKill} of ${p.n} (${Math.round((o.roundsWithKill / p.n) * 100)}%)</td></tr>`).join("") + `</table>`;
}

function renderEvidence() {
  const p = panel(), h = p && state.habit !== null ? p.habits[state.habit] : null;
  $("evidence-panel").hidden = !h;
  if (!h) return;
  const t = state.team;
  $("evidence").innerHTML = `<table><tr><th>Date</th><th>Opponent</th><th>Map</th><th class="num">Round</th><th>Result</th></tr>` +
    h.ev.map((i) => { const [date, opp, map, n, won] = t.labels[i]; return `<tr><td>${date}</td><td>${esc(t.opps[opp])}</td>
      <td>${titleCase(map)}</td><td class="num">${n}</td><td class="res ${won ? "w" : "l"}">${won ? "WIN" : "LOSS"}</td></tr>`; }).join("") + `</table>` +
    (h.count > h.ev.length ? `<p class="muted">The ${h.ev.length} most recent of ${h.count} rounds. The full app lists all of them.</p>` : "");
}

// ---------- map ----------
function drawMap() {
  const cv = $("map"), c = cv.getContext("2d"), S = cv.width;
  c.clearRect(0, 0, S, S);
  const p = panel(), meta = p && state.index.maps[p.map];
  if (!meta) { $("map-sub").textContent = "no map"; return; }
  const f = meta.frame, span = f.x1 - f.x0, N = state.index.cells, cs = S / N;
  const P = (x, y) => [((x - f.x0) / span) * S, S - ((y - f.y0) / span) * S];
  c.imageSmoothingEnabled = true;
  c.drawImage(outline(p.map, meta.grid), 0, 0, S, S);
  const habit = state.habit !== null ? p.habits[state.habit] : null;
  const layers = habit ? [[roleOf(habit.agent), habit.cells]] : state.index.roles.map((r, i) => [r, p.cells[i]]);
  let casts = 0;
  const all = layers.flatMap(([, s]) => decode(s));
  const max = Math.max(1, ...all.map(([, n]) => n));
  for (const [role, s] of layers) {
    c.fillStyle = COLORS[role];
    for (const [cell, n] of decode(s)) {
      casts += n;
      const gx = cell % N, gy = Math.floor(cell / N);
      c.globalAlpha = 0.3 + 0.65 * Math.sqrt(n / max);
      c.fillRect(gx * cs + 1, S - (gy + 1) * cs + 1, cs - 2, cs - 2);
    }
  }
  c.globalAlpha = 1;
  if (state.showOp) {
    c.strokeStyle = "#fff"; c.lineWidth = 1.5;
    for (const [cell] of decode(p.opCells)) {
      const px = (cell % N + 0.5) * cs, py = S - (Math.floor(cell / N) + 0.5) * cs;
      c.beginPath(); c.moveTo(px - 4, py - 4); c.lineTo(px + 4, py + 4); c.moveTo(px + 4, py - 4); c.lineTo(px - 4, py + 4); c.stroke();
    }
  }
  for (const s of meta.sites) {
    const [px, py] = P(s.x, s.y);
    c.fillStyle = "rgba(250,204,21,.9)"; c.font = "600 14px system-ui";
    c.textAlign = "center"; c.fillText(s.name.replace(" site", ""), px, py + 5);
  }
  if (habit) {
    const [px, py] = P(habit.x, habit.y);
    c.strokeStyle = COLORS.accent; c.lineWidth = 2.5;
    c.beginPath(); c.arc(px, py, (habit.radius / span) * S, 0, Math.PI * 2); c.stroke();
  }
  const w = state.window.split(",").map(Number);
  $("map-sub").textContent = `${titleCase(p.map)} · ${p.n} rounds · ${casts} casts ${w[0] < 0 ? "in buy phase" : `${fmtT(w[0])}–${fmtT(w[1])}`}` +
    (!state.map ? " · most played map in view" : "") + " · binned";
}

const outlines = new Map();
function outline(map, grid) {
  if (outlines.has(map)) return outlines.get(map);
  const G = grid.length, cv = document.createElement("canvas");
  cv.width = cv.height = G;
  const ctx = cv.getContext("2d"), img = ctx.createImageData(G, G);
  grid.forEach((row, gy) => {
    for (let gx = 0; gx < G; gx++) if (row[gx] === "1") img.data.set([40, 50, 63, 255], ((G - 1 - gy) * G + gx) * 4);
  });
  ctx.putImageData(img, 0, 0);
  outlines.set(map, cv);
  return cv;
}

function tip(e, html) {
  const t = $("tip");
  if (!e) { t.hidden = true; return; }
  t.innerHTML = html; t.hidden = false;
  t.style.left = Math.min(e.clientX + 14, innerWidth - 330) + "px";
  t.style.top = e.clientY + 14 + "px";
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
}

init().catch((err) => { document.body.insertAdjacentHTML("afterbegin", `<p style="color:#f87171;padding:12px">${esc(err.message)}</p>`); });
