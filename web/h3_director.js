import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

// H3 Director Desk: storyboard timeline for chained H3 long takes.
// It drives H3 Motion Context's Load/Save clip_index widgets (the same widgets the Motion Context Chain node
// writes), copies context_length / geiru_drop from the Motion Context node into itself, sets Chain Upscale's
// upscale_steps per segment, and queues one segment at a time.

const DESK = "H3DirectorDesk";
const LOAD = "MiniMaxH3MotionContextLoadLatent";
const SAVE = "MiniMaxH3MotionContextSaveLatent";
const MC = "MiniMaxH3MotionContext";
const UPSCALE = "MiniMaxH3ChainUpscale";

const CSS = `
.h3d{display:flex;flex-direction:column;gap:6px;color:#ddd;font:12px/1.35 sans-serif;width:100%;box-sizing:border-box;}
.h3d-head{display:flex;justify-content:space-between;opacity:.8;font-size:11px;}
.h3d-strip{display:flex;gap:3px;min-height:44px;overflow-x:auto;padding-bottom:2px;}
.h3d-seg{position:relative;flex:0 0 auto;min-width:46px;border-radius:4px;padding:4px 5px;cursor:pointer;box-sizing:border-box;
  border:2px solid transparent;background:#3a3a3a;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;}
.h3d-seg .t{font-weight:600;font-size:11px;overflow:hidden;text-overflow:ellipsis;}
.h3d-seg .d{font-size:10px;opacity:.8;}
.h3d-seg.made{background:#29405f;} .h3d-seg.ok{background:#2f5a35;} .h3d-seg.stale{background:#6a5220;}
.h3d-seg.run{background:#7a3d1d;} .h3d-seg.sel{border-color:#e8e8e8;}
.h3d-add{flex:0 0 34px;border:1px dashed #666;border-radius:4px;display:flex;align-items:center;justify-content:center;cursor:pointer;font-size:18px;opacity:.7;}
.h3d-row{display:flex;gap:6px;align-items:center;}
.h3d-row label{opacity:.75;font-size:11px;}
.h3d input,.h3d textarea{background:#1c1c1c;color:#ddd;border:1px solid #555;border-radius:4px;padding:4px;font:12px sans-serif;box-sizing:border-box;}
.h3d input.name{flex:1;} .h3d input.num{width:64px;} .h3d input.seed{width:110px;}
.h3d textarea{width:100%;min-height:150px;resize:vertical;font:11.5px/1.4 Consolas,monospace;}
.h3d button{flex:1;cursor:pointer;border:1px solid #555;background:#2a2a2a;color:#ddd;border-radius:4px;padding:6px 4px;font:12px sans-serif;}
.h3d button:hover{background:#3a3a3a;} .h3d button:disabled{opacity:.4;cursor:default;}
.h3d button.go{border-color:#6f8bbd;background:#1f2a3a;color:#c5d4ee;}
.h3d button.ok{border-color:#5e9a63;background:#1f3322;color:#cfe8d1;}
.h3d button.small{flex:0 0 auto;padding:3px 8px;font-size:11px;}
.h3d-msg{min-height:15px;font-size:11px;opacity:.85;}
.h3d video{width:100%;max-height:260px;background:#000;border-radius:4px;}
`;

let cssDone = false;
function css() {
  if (cssDone) return;
  cssDone = true;
  const s = document.createElement("style");
  s.textContent = CSS;
  document.head.appendChild(s);
}

function stopEvents(el) {
  for (const t of ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "dblclick", "contextmenu", "wheel", "keydown"]) {
    el.addEventListener(t, (e) => e.stopPropagation());
  }
}

function nodesOf(graph) { return graph?._nodes || graph?.nodes || []; }
function allNodes() {
  const out = [], seen = new Set();
  const visit = (g) => {
    if (!g || seen.has(g)) return;
    seen.add(g);
    for (const n of nodesOf(g)) { out.push(n); if (n?.subgraph) visit(n.subgraph); }
  };
  visit(app.rootGraph || app.graph);
  return out;
}
const byClass = (cls) => allNodes().filter((n) => n.comfyClass === cls);
const widget = (node, name) => node?.widgets?.find((w) => w.name === name);
function setW(node, name, value) {
  const w = widget(node, name);
  if (!w) return false;
  w.value = value;
  w.callback?.(value);
  return true;
}

const randSeed = () => Math.floor(Math.random() * 2 ** 32);
const fmt = (s) => (Math.round(s * 10) / 10).toString().replace(/\.0$/, "") + " s";

class Desk {
  constructor(node) {
    this.node = node;
    this.sel = 0;
    this.status = { clips: [], videos: {} };
    this.running = null;
    this.okSet = new Set();
    this.build();
    this.load();
    // the storyboard widget can be filled after the node is made (API json, paste, undo): follow it
    this.timer = setInterval(() => {
      const v = widget(this.node, "storyboard")?.value;
      if (v != null && v !== this.lastSaved) this.load();
    }, 800);
  }

  // ---- storyboard (kept in the hidden `storyboard` widget so it saves with the workflow) ----
  load() {
    try {
      const d = JSON.parse(widget(this.node, "storyboard")?.value || "{}");
      this.sb = Array.isArray(d) ? { segments: d } : (d && typeof d === "object" ? d : { segments: [] });
    } catch (e) { this.sb = { segments: [] }; }
    if (!Array.isArray(this.sb.segments)) this.sb.segments = [];
    this.sb.segments = this.sb.segments || [];
    if (!this.sb.segments.length) this.sb.segments.push(this.blank());
    this.okSet = new Set(this.sb.approved || []);
    this.sel = Math.min(this.sel, this.sb.segments.length - 1);
    this.save();
    this.render();
    this.refresh();
  }
  save() {
    this.sb.approved = [...this.okSet].sort((a, b) => a - b);
    const w = widget(this.node, "storyboard");
    if (w) { w.value = JSON.stringify(this.sb, null, 1); this.lastSaved = w.value; }
    app.graph?.setDirtyCanvas?.(true, true);
  }
  blank() { return { name: "", seconds: 10, seed: randSeed(), steps: 0, prompt: "" }; }

  // ---- the Motion Context nodes this desk drives ----
  pair() {
    const loads = byClass(LOAD), saves = byClass(SAVE);
    if (loads.length !== 1 || saves.length !== 1) return null;
    return { load: loads[0], save: saves[0] };
  }
  chain() {
    const p = this.pair();
    const prefix = String(widget(p?.save, "filename_prefix")?.value || "");
    const i = prefix.replace(/\\/g, "/").lastIndexOf("/");
    return i > 0 ? prefix.slice(0, i) : (widget(p?.load, "latent_path")?.value || "");
  }
  upscaleFolder() { return String(widget(byClass(UPSCALE)[0], "output_folder")?.value || ""); }

  async refresh() {
    const chain = this.chain();
    if (!chain) { this.status = { clips: [], videos: {} }; this.render(); return; }
    try {
      const q = new URLSearchParams({ chain, upscale_folder: this.upscaleFolder() });
      const r = await api.fetchApi(`/h3_director/status?${q}`);
      this.status = await r.json();
    } catch (e) { /* server busy: keep the old status */ }
    this.render();
  }
  made(i) { return this.status.clips.some((c) => c.index === i); }
  video(i) { return this.status.videos?.[i]; }

  // ---- actions ----
  async generate(i, reroll) {
    const segs = this.sb.segments;
    const seg = segs[i - 1];
    const p = this.pair();
    if (!p) return this.msg("Need exactly one H3 Motion Context Load Latent and one Save Latent in the workflow.");
    if (!seg?.prompt?.trim()) return this.msg(`Segment ${i} has no prompt yet.`);
    if (i > 1 && !this.made(i - 1)) return this.msg(`Make segment ${i - 1} first: segment ${i} continues from it.`);
    const later = this.status.clips.filter((c) => c.index > i).map((c) => c.index);
    if (later.length && !confirm(`Segments ${later.join(", ")} were made after segment ${i}. ` +
        `Remaking ${i} leaves them continuing from the old version (they will need remaking too). Go on?`)) return;
    if (reroll) seg.seed = randSeed();
    for (const k of later.concat([i])) this.okSet.delete(k);
    // keep this desk's length maths in step with Motion Context
    const mc = byClass(MC)[0];
    if (mc) {
      const ctx = widget(mc, "context_length")?.value;
      const gd = widget(mc, "geiru_drop")?.value;
      if (ctx != null) setW(this.node, "context_length", ctx | 0);
      if (gd != null) setW(this.node, "geiru_drop", !!gd);
    }
    setW(p.load, "clip_index", i - 1);
    setW(p.save, "clip_index", i);
    const up = byClass(UPSCALE)[0];
    if (up && seg.steps > 0) setW(up, "upscale_steps", seg.steps | 0);
    this.save();
    this.running = i;
    this.render();
    this.msg(`${reroll ? "Re-rolling" : "Making"} segment ${i} (seed ${seg.seed})…`);
    try { await app.queuePrompt(0, 1); } catch (e) { this.running = null; this.msg("Queue failed: " + e); this.render(); }
  }
  approve(i) {
    if (!this.made(i)) return this.msg(`Segment ${i} is not made yet.`);
    this.okSet.add(i);
    if (i >= this.sb.segments.length) this.sb.segments.push(this.blank());
    this.sel = i;                      // the next segment
    this.save();
    this.render();
    this.msg(`Segment ${i} approved. Write segment ${i + 1}, then Make it.`);
    this.ta?.focus();
  }
  add() { this.sb.segments.push(this.blank()); this.sel = this.sb.segments.length - 1; this.save(); this.render(); }
  remove(i) {
    if (this.sb.segments.length <= 1) return;
    if (this.made(i) && !confirm(`Segment ${i} was already made. Remove it from the storyboard anyway?`)) return;
    this.sb.segments.splice(i - 1, 1);
    this.sel = Math.max(0, Math.min(this.sel, this.sb.segments.length - 1));
    this.save(); this.render();
  }
  done(ok) {
    if (this.running == null) return;
    const i = this.running;
    this.running = null;
    this.msg(ok ? `Segment ${i} is done: watch it below, then Approve or Re-roll.` : `Segment ${i} stopped or failed.`);
    this.refresh();
  }

  // ---- UI ----
  msg(t) { if (this.msgEl) this.msgEl.textContent = t; }
  build() {
    css();
    const root = document.createElement("div");
    root.className = "h3d";
    stopEvents(root);
    root.innerHTML = `
      <div class="h3d-head"><span class="tot"></span><span class="ch"></span></div>
      <div class="h3d-strip"></div>
      <div class="h3d-row">
        <label>#</label><span class="idx" style="min-width:18px"></span>
        <input class="name" placeholder="segment name"/>
        <label>sec</label><input class="num sec" type="number" min="1" max="15" step="0.5"/>
        <label>steps</label><input class="num steps" type="number" min="0" max="8" step="1" title="refine steps for this segment (0 = keep Chain Upscale's)"/>
      </div>
      <div class="h3d-row"><label>seed</label><input class="seed" type="number"/>
        <button class="small dice" title="new random seed">🎲</button><span style="flex:1"></span>
        <button class="small up" title="move left">◀</button><button class="small down" title="move right">▶</button>
        <button class="small del" title="remove segment">✕</button></div>
      <textarea placeholder="Prompt for this segment. From segment 2 on, start with 'already in progress' and keep the first 1.6 s as the held end of the previous segment."></textarea>
      <div class="h3d-row"><button class="go make">▶ Make</button><button class="reroll">🎲 Re-roll</button><button class="ok approve">✓ Approve → next</button></div>
      <div class="h3d-msg"></div>
      <video controls playsinline></video>
      <div class="h3d-row"><button class="small imp">Import JSON</button><button class="small exp">Copy JSON</button>
        <span style="flex:1"></span><button class="small mov">Play movie</button><button class="small ref">↻</button></div>`;
    const $ = (s) => root.querySelector(s);
    this.strip = $(".h3d-strip"); this.msgEl = $(".h3d-msg"); this.ta = $("textarea"); this.vid = $("video");
    this.vid.style.display = "none";
    const seg = () => this.sb.segments[this.sel];
    $(".name").oninput = (e) => { seg().name = e.target.value; this.save(); this.renderStrip(); };
    $(".sec").oninput = (e) => { seg().seconds = Math.max(1, Math.min(15, +e.target.value || 5)); this.save(); this.renderStrip(); };
    $(".steps").oninput = (e) => { seg().steps = Math.max(0, +e.target.value | 0); this.save(); };
    $(".seed").oninput = (e) => { seg().seed = +e.target.value | 0; this.save(); };
    $(".dice").onclick = () => { seg().seed = randSeed(); this.save(); this.render(); };
    this.ta.oninput = (e) => { seg().prompt = e.target.value; this.save(); };
    $(".up").onclick = () => this.move(-1);
    $(".down").onclick = () => this.move(1);
    $(".del").onclick = () => this.remove(this.sel + 1);
    $(".make").onclick = () => this.generate(this.sel + 1, false);
    $(".reroll").onclick = () => this.generate(this.sel + 1, true);
    $(".approve").onclick = () => this.approve(this.sel + 1);
    $(".ref").onclick = () => this.refresh();
    $(".mov").onclick = () => this.play(this.status.videos?.movie);
    $(".exp").onclick = async () => { await navigator.clipboard.writeText(JSON.stringify(this.sb, null, 1)); this.msg("Storyboard copied."); };
    $(".imp").onclick = () => {
      const t = prompt("Paste a storyboard JSON ({\"segments\": [...]} or a list of segments):");
      if (!t) return;
      try { const d = JSON.parse(t); this.sb = Array.isArray(d) ? { segments: d } : d; this.okSet = new Set(this.sb.approved || []);
        this.sel = 0; this.save(); this.load(); this.msg(`Imported ${this.sb.segments.length} segments.`); }
      catch (e) { this.msg("Not valid JSON: " + e.message); }
    };
    this.root = root;
    this.els = { name: $(".name"), sec: $(".sec"), steps: $(".steps"), seed: $(".seed"), idx: $(".idx"), tot: $(".tot"), ch: $(".ch"),
                 make: $(".make"), reroll: $(".reroll"), approve: $(".approve") };
  }
  move(d) {
    const s = this.sb.segments, j = this.sel + d;
    if (j < 0 || j >= s.length) return;
    [s[this.sel], s[j]] = [s[j], s[this.sel]];
    this.sel = j; this.save(); this.render();
  }
  play(v) {
    if (!v) { this.vid.style.display = "none"; this.vid.removeAttribute("src"); return; }
    const q = new URLSearchParams({ filename: v.filename, subfolder: v.subfolder, type: "output", t: String(v.mtime) });
    const src = api.apiURL(`/view?${q}`);
    if (this.vid.getAttribute("src") !== src) { this.vid.src = src; }
    this.vid.style.display = "";
  }
  renderStrip() {
    const segs = this.sb.segments;
    const total = segs.reduce((a, s) => a + (+s.seconds || 0), 0);
    this.els.tot.textContent = `${segs.length} segments · ${fmt(total)}`;
    this.els.ch.textContent = this.chain() ? `chain: ${this.chain()}` : "no Motion Context Save Latent found";
    this.strip.innerHTML = "";
    segs.forEach((s, k) => {
      const i = k + 1, el = document.createElement("div");
      const made = this.made(i);
      const stale = made && this.status.clips.some((c) => c.index < i && c.mtime > this.status.clips.find((x) => x.index === i).mtime);
      el.className = "h3d-seg" + (this.running === i ? " run" : this.okSet.has(i) ? " ok" : stale ? " stale" : made ? " made" : "") +
                     (k === this.sel ? " sel" : "");
      el.style.width = `${Math.max(46, (+s.seconds || 1) * 14)}px`;
      el.title = `${i}. ${s.name || ""}\n${this.running === i ? "running" : this.okSet.has(i) ? "approved" : stale ? "older than the segment before it: remake" : made ? "made, not approved" : "not made"}`;
      el.innerHTML = `<div class="t">${i}. ${(s.name || "").replace(/</g, "&lt;")}</div><div class="d">${fmt(+s.seconds || 0)}${this.okSet.has(i) ? " ✓" : ""}</div>`;
      el.onclick = () => { this.sel = k; this.render(); };
      this.strip.appendChild(el);
    });
    const add = document.createElement("div");
    add.className = "h3d-add"; add.textContent = "+"; add.title = "add a segment";
    add.onclick = () => this.add();
    this.strip.appendChild(add);
  }
  render() {
    if (!this.root) return;
    this.renderStrip();
    const s = this.sb.segments[this.sel], i = this.sel + 1;
    this.els.idx.textContent = i;
    for (const [k, v] of [["name", s.name || ""], ["sec", s.seconds], ["steps", s.steps || 0], ["seed", s.seed]]) {
      if (document.activeElement !== this.els[k]) this.els[k].value = v;
    }
    if (document.activeElement !== this.ta) this.ta.value = s.prompt || "";
    const busy = this.running != null;
    this.els.make.disabled = busy || (i > 1 && !this.made(i - 1));
    this.els.make.textContent = this.made(i) ? `▶ Remake ${i}` : `▶ Make ${i}`;
    this.els.reroll.disabled = busy || (i > 1 && !this.made(i - 1));
    this.els.approve.disabled = busy || !this.made(i);
    this.play(this.video(i));
  }
}

const desks = new Set();
api.addEventListener("execution_success", () => desks.forEach((d) => d.done(true)));
api.addEventListener("execution_error", () => desks.forEach((d) => d.done(false)));
api.addEventListener("execution_interrupted", () => desks.forEach((d) => d.done(false)));

app.registerExtension({
  name: "h3.director.desk",
  async beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData.name !== DESK) return;
    const created = nodeType.prototype.onNodeCreated;
    nodeType.prototype.onNodeCreated = function () {
      const r = created?.apply(this, arguments);
      const sw = widget(this, "storyboard");
      if (sw) {                                   // edited in the panel; keep it saved but out of sight
        sw.hidden = true;
        sw.computeSize = () => [0, -4];
        if (sw.element) sw.element.style.display = "none";
        if (sw.inputEl) sw.inputEl.style.display = "none";
      }
      const desk = new Desk(this);
      this.__h3desk = desk;
      desks.add(desk);
      const dw = this.addDOMWidget("h3_director", "H3DIRECTOR", desk.root, { serialize: false, getMinHeight: () => 560 });
      if (dw) dw.serialize = false;              // keep it out of widgets_values so saved workflows stay aligned
      this.size = [Math.max(this.size[0], 520), Math.max(this.size[1], 760)];
      return r;
    };
    const configured = nodeType.prototype.onConfigure;
    nodeType.prototype.onConfigure = function () {
      const r = configured?.apply(this, arguments);
      this.__h3desk?.load();                      // workflow loaded: read its storyboard
      return r;
    };
    const removed = nodeType.prototype.onRemoved;
    nodeType.prototype.onRemoved = function () {
      clearInterval(this.__h3desk?.timer);
      desks.delete(this.__h3desk);
      return removed?.apply(this, arguments);
    };
  },
});
