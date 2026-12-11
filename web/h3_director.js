import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

// H3 Director Desk: storyboard timeline for chained H3 long takes.
// It drives H3 Motion Context's Load/Save clip_index widgets (the same widgets the Motion Context Chain node writes),
// copies context_length / geiru_drop from the Motion Context node, sets Chain Upscale's scale and upscale_steps, keeps
// every take of a segment as a version, and queues one segment at a time.

const DESK = "H3DirectorDesk";
const LOAD = "MiniMaxH3MotionContextLoadLatent";
const SAVE = "MiniMaxH3MotionContextSaveLatent";
const MC = "MiniMaxH3MotionContext";
const UPSCALE = "MiniMaxH3ChainUpscale";
const FPS = 24;

const PRESETS = [
  ["fast169", "Fast 16:9 · 960×544 → 1088p", 960, 544],
  ["pro169", "Pro 16:9 · 1280×720 → 1440p", 1280, 720],
  ["fast916", "Fast 9:16 · 544×960 → 1920 tall", 544, 960],
  ["pro916", "Pro 9:16 · 720×1280 → 2560 tall", 720, 1280],
  ["fast11", "Fast 1:1 · 736×736", 736, 736],
  ["custom", "Custom", 0, 0],
];

const CSS = `
.h3d{display:flex;flex-direction:column;gap:6px;color:#ddd;font:12px/1.35 sans-serif;width:100%;box-sizing:border-box;position:relative;}
.h3d-head{display:flex;justify-content:space-between;opacity:.8;font-size:11px;}
.h3d-tl{display:flex;gap:4px;align-items:stretch;}
.h3d-tl .tlmain{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:2px;}
.h3d-strip{display:flex;gap:0;min-height:44px;}
.h3d-audio{position:relative;height:34px;background:#181818;border:1px solid #444;border-radius:3px;overflow:hidden;}
.h3d-audio canvas{display:block;height:34px;}
.h3d-audio{cursor:pointer;}
.h3d-audio .phead{position:absolute;top:0;bottom:0;width:2px;margin-left:-1px;background:#ffcc33;box-shadow:0 0 3px #ffcc33;pointer-events:none;z-index:2;}
.h3d .aplay{min-width:72px;}
.h3d .atime{display:inline-block;min-width:92px;font-variant-numeric:tabular-nums;font-family:Consolas,monospace;font-size:11px;opacity:.8;}
.h3d-audio .aover{position:absolute;top:0;bottom:0;background:repeating-linear-gradient(45deg,#7a3d1d55 0 6px,transparent 6px 12px);pointer-events:none;}
.h3d-ruler{position:relative;height:13px;font-size:9.5px;opacity:.6;}
.h3d-ruler span{position:absolute;transform:translateX(-50%);white-space:nowrap;}
.h3d-ruler span:first-child{transform:none;}
.h3d-seg{position:relative;flex:0 0 auto;min-width:0;overflow:hidden;box-shadow:inset -2px 0 0 #1a1a1a;border-radius:4px;padding:4px 5px;cursor:pointer;box-sizing:border-box;
  border:2px solid transparent;background:#3a3a3a;overflow:hidden;white-space:nowrap;}
.h3d-seg .t{font-weight:600;font-size:11px;overflow:hidden;text-overflow:ellipsis;}
.h3d-seg .d{font-size:10px;opacity:.8;}
.h3d-seg.made{background:#29405f;} .h3d-seg.ok{background:#2f5a35;} .h3d-seg.stale{background:#6a5220;}
.h3d-seg.run{background:#7a3d1d;} .h3d-seg.sel{border-color:#e8e8e8;}
.h3d-seg .ic{position:absolute;right:3px;top:2px;font-size:10px;opacity:.9;}
.h3d-add{flex:0 0 34px;border:1px dashed #666;border-radius:4px;display:flex;align-items:center;justify-content:center;cursor:pointer;font-size:18px;opacity:.7;}
.h3d-row{display:flex;gap:6px;align-items:center;flex-wrap:wrap;}
.h3d-row label{opacity:.75;font-size:11px;}
.h3d input,.h3d textarea,.h3d select{background:#1c1c1c;color:#ddd;border:1px solid #555;border-radius:4px;padding:3px 4px;font:12px sans-serif;box-sizing:border-box;}
.h3d input.name{flex:1;min-width:120px;} .h3d input.num{width:62px;} .h3d input.seed{width:110px;}
.h3d textarea{width:100%;min-height:170px;resize:vertical;font:11.5px/1.4 Consolas,monospace;}
.h3d button{flex:1;cursor:pointer;border:1px solid #555;background:#2a2a2a;color:#ddd;border-radius:4px;padding:6px 4px;font:12px sans-serif;}
.h3d button:hover{background:#3a3a3a;} .h3d button:disabled{opacity:.4;cursor:default;}
.h3d button.go{border-color:#6f8bbd;background:#1f2a3a;color:#c5d4ee;}
.h3d button.ok{border-color:#5e9a63;background:#1f3322;color:#cfe8d1;}
.h3d button.small{flex:0 0 auto;padding:3px 8px;font-size:11px;}
.h3d details{border:1px solid #444;border-radius:4px;padding:4px 6px;}
.h3d summary{cursor:pointer;opacity:.85;font-size:11.5px;}
.h3d-box{display:flex;flex-direction:column;gap:5px;margin-top:5px;}
.h3d-files{display:flex;gap:4px;flex-wrap:wrap;align-items:center;}
.h3d-file{position:relative;border:1px solid #555;border-radius:3px;font-size:10.5px;padding:2px 16px 2px 4px;max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.h3d-file img{display:block;height:46px;max-width:80px;object-fit:cover;margin:-2px -16px -2px -4px;}
.h3d-file .x{position:absolute;right:2px;top:0;cursor:pointer;opacity:.8;}
.h3d-file .sh{position:absolute;right:13px;top:0;cursor:pointer;font-size:10px;}
.h3d-file.pick img{cursor:pointer;opacity:.35;}
.h3d-file.pick.on{border-color:#6fa8ff;box-shadow:0 0 0 1px #6fa8ff;}
.h3d-file.pick.on img{opacity:1;}
.h3d-file.pick .sh{opacity:.45;}
.h3d-file.pick.shared .sh{opacity:1;}
.h3d-file.pick.shared{border-color:#e0b050;box-shadow:0 0 0 1px #e0b050;}
.h3d .hint{opacity:.65;font-size:11px;}
.h3d-card{display:flex;flex-direction:column;gap:6px;border:1px solid #4a4a4a;border-radius:6px;padding:7px 8px;background:#202020;}
.h3d .segtitle{font-size:14px;margin-right:6px;}
.h3d .sec-l{min-width:78px;font-weight:600;opacity:.95;}
.h3d-file.pick.aud{cursor:pointer;opacity:.5;padding-top:4px;padding-bottom:4px;}
.h3d-file.pick.aud.on{opacity:1;}
.h3d-file .pn{position:absolute;left:2px;bottom:1px;font-size:10px;background:#000b;padding:0 3px;border-radius:2px;}
.h3d-at{position:absolute;z-index:10;background:#222;border:1px solid #666;border-radius:4px;padding:3px;max-height:260px;overflow:auto;min-width:190px;box-shadow:0 4px 12px #000a;}
.h3d-at div{display:flex;align-items:center;gap:6px;padding:3px 5px;cursor:pointer;border-radius:3px;font:12px sans-serif;color:#ddd;}
.h3d-at div.on,.h3d-at div:hover{background:#3a5a8a;}
.h3d-at img{height:34px;width:34px;object-fit:cover;border-radius:2px;}
.h3d-at .ai{width:34px;text-align:center;font-size:18px;}
.h3d-msg{min-height:15px;font-size:11px;opacity:.85;}
.h3d-vids{display:flex;gap:4px;} .h3d-vids video{flex:1;min-width:0;max-height:260px;background:#000;border-radius:4px;}
.h3d-ver{display:flex;gap:4px;flex-wrap:wrap;align-items:center;font-size:11px;}
.h3d-ver span.v{border:1px solid #555;border-radius:3px;padding:1px 6px;cursor:pointer;}
.h3d-ver span.v.on{border-color:#e0b04a;color:#e0b04a;}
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
  for (const t of ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "dblclick", "contextmenu", "wheel", "keydown", "keyup"]) {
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
const fmt = (s) => (Math.round(s * 100) / 100).toString() + " s";
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const baseFrames = (sec) => 17 * Math.max(1, Math.round((sec * FPS - 5) / 17)) + 5;
const ts = (s) => { const m = Math.floor(s / 60), r = s - m * 60; return `${String(m).padStart(2, "0")}:${r.toFixed(3).padStart(6, "0")}`; };
const viewUrl = (v) => api.apiURL(`/view?${new URLSearchParams({ filename: v.filename, subfolder: v.subfolder || "", type: v.type || "output", t: String(v.mtime || "") })}`);
const inputUrl = (name) => api.apiURL(`/view?${new URLSearchParams({ filename: name, type: "input" })}`);

async function upload(accept, given) {
  let file = given;
  if (!file) {
    const inp = document.createElement("input");
    inp.type = "file"; inp.accept = accept;
    file = await new Promise((res) => { inp.onchange = () => res(inp.files[0]); inp.click(); });
  }
  if (!file) return null;
  const body = new FormData();
  body.append("image", file);
  body.append("type", "input");
  const r = await api.fetchApi("/upload/image", { method: "POST", body });
  if (r.status !== 200) throw new Error(`upload failed (${r.status})`);
  const j = await r.json();
  return j.subfolder ? `${j.subfolder}/${j.name}` : j.name;
}

class Desk {
  constructor(node) {
    this.node = node;
    this.sel = 0;
    this.status = { clips: [], videos: {}, versions: {} };
    this.running = null;
    this.auto = false;
    this.compare = null;
    this.build();
    this.load();
    this.timer = setInterval(() => {
      const v = widget(this.node, "storyboard")?.value;
      if (v != null && v !== this.lastSaved) this.load();
    }, 800);
  }

  // ---------------- storyboard (kept in the hidden `storyboard` widget so it saves with the workflow)
  load() {
    try {
      const d = JSON.parse(widget(this.node, "storyboard")?.value || "{}");
      this.sb = Array.isArray(d) ? { segments: d } : (d && typeof d === "object" ? d : { segments: [] });
    } catch (e) { this.sb = { segments: [] }; }
    const sb = this.sb;
    if (!Array.isArray(sb.segments)) sb.segments = [];
    if (!sb.segments.length) sb.segments.push(this.blank());
    sb.width ??= 960; sb.height ??= 544; sb.preset ??= "fast169"; sb.scale ??= "2x";
    sb.refs ??= []; sb.voices ??= [];
    if (typeof sb.voice === "string" && sb.voice && !sb.voices.length) sb.voices = [{ file: sb.voice, subject: 1 }];
    delete sb.voice;
    for (const x of sb.segments) if (typeof x.voice === "string" && !['default', 'none', ''].includes(x.voice)) x.voice = [{ file: x.voice, subject: 1 }];
    sb.master_audio ??= ""; sb.master_offset ??= 0; sb.ref_image_size ??= "match";
    if (!Array.isArray(sb.pool)) {
      sb.pool = [...new Set([...sb.refs, ...sb.segments.flatMap((x) => Array.isArray(x.refs) ? x.refs : [])])];
      for (const x of sb.segments) x.pick = Array.isArray(x.refs) ? x.refs.filter((n) => !sb.refs.includes(n)) : [];
    }
    for (const x of sb.segments) if (!Array.isArray(x.pick)) x.pick = [];
    if (!Array.isArray(sb.vpool)) {
      sb.vpool = [];
      const addv = (v) => { if (v?.file && !sb.vpool.some((y) => y.file === v.file)) sb.vpool.push({ file: v.file, subject: v.subject || sb.vpool.length + 1 }); };
      sb.voices.forEach(addv); sb.segments.forEach((x) => Array.isArray(x.voice) && x.voice.forEach(addv));
      sb.vshared = sb.segments.some((x) => x.voice === "default" || x.voice == null) ? sb.voices.map((v) => v.file) : [];
      for (const x of sb.segments) x.vpick = Array.isArray(x.voice) ? x.voice.map((v) => v.file).filter((f) => !sb.vshared.includes(f)) : [];
    }
    sb.vshared ??= [];
    for (const x of sb.segments) if (!Array.isArray(x.vpick)) x.vpick = [];
    if (![1, 2, 3].includes(+sb.steps)) sb.steps = 1;
    this.okSet = new Set(sb.approved || []);
    this.sel = Math.min(this.sel, sb.segments.length - 1);
    this.save();
    this.render();
    this.refresh();
  }
  segVoices(s) { return this.sb.vpool.filter((v) => this.sb.vshared.includes(v.file) || (s.vpick || []).includes(v.file)).slice(0, 3); }
  segRefs(s) { return this.sb.pool.filter((n) => this.sb.refs.includes(n) || (s.pick || []).includes(n)); }
  save() {
    for (const x of this.sb.segments) { x.refs = this.segRefs(x); x.voice = this.segVoices(x).map((v) => ({ ...v })); }
    this.sb.voices = this.sb.vpool.filter((v) => this.sb.vshared.includes(v.file)).map((v) => ({ ...v }));
    this.sb.approved = [...this.okSet].sort((a, b) => a - b);
    const w = widget(this.node, "storyboard");
    if (w) { w.value = JSON.stringify(this.sb, null, 1); this.lastSaved = w.value; }
    app.graph?.setDirtyCanvas?.(true, true);
  }
  blank() { return { name: "", seconds: 10, seed: randSeed(), steps: 0, prompt: "", voice: [], lock: "off", pick: [], vpick: [] }; }
  seg() { return this.sb.segments[this.sel]; }

  // ---------------- the nodes this desk drives
  pair() {
    const loads = byClass(LOAD), saves = byClass(SAVE);
    if (loads.length !== 1 || saves.length !== 1) return null;
    return { load: loads[0], save: saves[0] };
  }
  chain() {
    const p = this.pair();
    const prefix = String(widget(p?.save, "filename_prefix")?.value || "").replace(/\\/g, "/");
    const i = prefix.lastIndexOf("/");
    return i > 0 ? prefix.slice(0, i) : String(widget(p?.load, "latent_path")?.value || "");
  }
  upscaleFolder() { return String(widget(byClass(UPSCALE)[0], "output_folder")?.value || ""); }
  ctx() { return (widget(byClass(MC)[0], "context_length")?.value ?? widget(this.node, "context_length")?.value ?? 39) | 0; }
  held(i) { return i <= 1 ? 0 : this.ctx(); }                       // previous clip's frames at the head
  kept(i, sec) { return baseFrames(+sec || 5) - (i <= 1 ? 0 : 5); }   // frames it adds to the movie
  film(i, sec) { return this.kept(i, sec) + (i >= this.sb.segments.length ? 17 : 0); }  // the last clip also keeps its 17-frame tail
  made_len(i, sec) { return baseFrames(+sec || 5) + (i <= 1 ? 0 : this.ctx() - 5) + 17; }

  async refresh() {
    const chain = this.chain();
    if (chain) {
      try {
        const r = await api.fetchApi(`/h3_director/status?${new URLSearchParams({ chain, upscale_folder: this.upscaleFolder() })}`);
        this.status = await r.json();
      } catch (e) { /* busy */ }
    }
    this.render();
  }
  made(i) { return this.status.clips.some((c) => c.index === i); }
  video(i) { return this.status.videos?.[i]; }
  versions(i) { return this.status.versions?.[i] || []; }
  async post(body) {
    const r = await api.fetchApi("/h3_director/version", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chain: this.chain(), upscale_folder: this.upscaleFolder(), ...body }) });
    const j = await r.json();
    if (j.error) throw new Error(j.error);
    return j;
  }

  // ---------------- actions
  async generate(i, reroll) {
    const segs = this.sb.segments, seg = segs[i - 1], p = this.pair();
    if (!p) return this.msg("Need exactly one H3 Motion Context Load Latent and one Save Latent in the workflow.");
    if (!seg?.prompt?.trim()) return this.msg(`Segment ${i} has no prompt yet.`);
    if (i > 1 && !this.made(i - 1)) return this.msg(`Make segment ${i - 1} first: segment ${i} continues from it.`);
    const later = this.status.clips.filter((c) => c.index > i).map((c) => c.index);
    if (!this.auto && later.length && !confirm(`Segments ${later.join(", ")} were made after segment ${i}. ` +
        `Remaking ${i} leaves them continuing from the old take (remake them too). Go on?`)) return;
    if (this.made(i)) {                                   // keep the current take as a version
      try { await this.post({ action: "archive", index: i, seed: seg.seed }); } catch (e) { this.msg("Could not keep the old take: " + e.message); }
    }
    if (reroll) seg.seed = randSeed();
    for (const k of later.concat([i])) this.okSet.delete(k);
    const mc = byClass(MC)[0];
    if (mc) {
      const c = widget(mc, "context_length")?.value, gd = widget(mc, "geiru_drop")?.value;
      if (c != null) setW(this.node, "context_length", c | 0);
      if (gd != null) setW(this.node, "geiru_drop", !!gd);
    }
    setW(p.load, "clip_index", i - 1);
    setW(p.save, "clip_index", i);
    const up = byClass(UPSCALE)[0];
    if (up) {
      setW(up, "scale", this.sb.scale || "2x");
      if (seg.steps > 0) setW(up, "upscale_steps", seg.steps | 0);
      else if (this.sb.steps > 0) setW(up, "upscale_steps", this.sb.steps | 0);
    }
    this.save();
    this.running = i;
    this.compare = null;
    this.render();
    this.msg(`${reroll ? "Re-rolling" : "Making"} segment ${i} (seed ${seg.seed})…`);
    try { await app.queuePrompt(0, 1); }
    catch (e) { this.running = null; this.auto = false; this.msg("Queue failed: " + e); this.render(); }
  }
  approve(i) {
    if (!this.made(i)) return this.msg(`Segment ${i} is not made yet.`);
    this.okSet.add(i);
    const last = i >= this.sb.segments.length;
    this.sel = Math.min(i, this.sb.segments.length - 1);
    this.save(); this.render();
    if (this.auto) return;
    this.msg(last ? `Segment ${i} approved. That was the last one: 🎬 Build movie, or + to add another segment.`
      : `Segment ${i} approved.` + (this.made(i + 1) ? "" : ` Now Make segment ${i + 1}.`));
  }
  async makeAll() {
    const next = this.sb.segments.findIndex((s, k) => !this.made(k + 1)) + 1;
    if (!next) return this.msg("Every segment is made.");
    this.auto = true;
    this.sel = next - 1;
    await this.generate(next, false);
  }
  async done(ok) {
    if (this.running == null) return;
    const i = this.running;
    this.running = null;
    await this.refresh();
    if (i === "movie") { if (ok) this.play(this.status.videos?.movie); return this.msg(ok ? "Movie built." : "The movie stopped or failed."); }
    if (!ok) { this.auto = false; return this.msg(`Segment ${i} stopped or failed.`); }
    if (this.auto) {
      this.approve(i);
      const nxt = this.sb.segments[i];
      if (nxt?.prompt?.trim()) { this.sel = i; return this.generate(i + 1, false); }
      this.auto = false;
      return this.msg(`Made up to segment ${i}.`);
    }
    this.msg(`Segment ${i} is done: watch it, then Approve or Re-roll.`);
  }
  async restore(i, ver) {
    if (!confirm(`Use take ${ver.id} for segment ${i}? The current take is kept as a version.`)) return;
    try {
      await this.post({ action: "restore", index: i, version: ver.id, seed: this.sb.segments[i - 1].seed });
      if (ver.seed != null) this.sb.segments[i - 1].seed = ver.seed;
      this.compare = null; this.save();
      const later = this.status.clips.filter((c) => c.index > i).map((c) => c.index);
      this.msg(`Segment ${i} now uses take ${ver.id}.` + (later.length ? ` Remake ${later.join(", ")}: they continued from the other take.` : ""));
    } catch (e) { this.msg("Restore failed: " + e.message); }
    this.refresh();
  }
  async buildMovie() {
    // the same request H3 Chain Upscale's Create movie button sends: only that node and what feeds it,
    // with make_movie on and no latent_path, so nothing is drafted and no clip is upscaled again
    const up = byClass(UPSCALE)[0];
    if (!up) return this.msg("No H3 Chain Upscale node in the workflow.");
    let n = this.sb.segments.length;
    while (n > 1 && !this.video(n) && !(this.sb.segments[n - 1].prompt || "").trim()) n--;   // ignore blank segments at the end
    const missing = this.sb.segments.slice(0, n).map((s, k) => k + 1).filter((i) => !this.video(i));
    if (missing.length) return this.msg(`Segments ${missing.join(", ")} have no upscaled clip yet.`);
    try {
      const p = await app.graphToPrompt();
      const out = p?.output || {};
      const key = Object.keys(out).find((k) => out[k]?.class_type === UPSCALE);
      const keep = {}, todo = [key];
      while (todo.length) {
        const id = todo.pop();
        if (keep[id] || !out[id]) continue;
        const spec = { ...out[id], inputs: { ...out[id].inputs } };
        if (id === key) { delete spec.inputs.latent_path; spec.inputs.make_movie = true; spec.inputs.run_upscale = true; }
        keep[id] = spec;
        for (const v of Object.values(spec.inputs)) if (Array.isArray(v) && v.length === 2 && out[String(v[0])]) todo.push(String(v[0]));
      }
      this.running = "movie"; this.render();
      this.msg("Building the movie…");
      await api.queuePrompt(0, { output: keep, workflow: p.workflow });
    } catch (e) { this.running = null; this.msg("Could not queue the movie: " + (e?.message || e)); this.render(); }
  }
  template() {
    const i = this.sel + 1, s = this.seg(), h = this.held(i) / FPS;
    const L = this.made_len(i, s.seconds) / FPS, end = L - 17 / FPS;
    const head = i === 1
      ? `summary:\n[reference generation] A ${Math.round(L)}-second cinematic ONE CONTINUOUS shot, no cuts: …\n`
      : `summary:\n[reference generation] A ${Math.round(L)}-second slice of ONE CONTINUOUS shot, already in progress, no cuts: …\n`;
    const open = i === 1
      ? `Beat 1 (00:00.000-…): …\n`
      : `The video opens already in progress, the camera keeping the same distance, height and framing as the moment before.\n` +
        `Beat 1 (00:00.000-${ts(h)}): exactly continuing the previous motion, nothing new happens.\nBeat 2 (${ts(h)}-…): …\n`;
    const t = head + `retention_analysis:\n…\ndetailed_description:\nONE continuous smooth shot, never cutting, never zooming.\n` + open +
      `Final beat (${ts(end - 0.6)}-${ts(L)}): keeps going at the same pace, nothing new happens.\n` +
      `overall_soundscape:\n… (environment sound only; nobody speaks unless a line is written here)\nnon_diegetic_music:\nNone. No music at all.`;
    const s2 = this.seg();
    if (s2.prompt?.trim() && !confirm("Replace this segment's prompt with the template?")) return;
    s2.prompt = t; this.save(); this.render();
  }
  async fitToAudio() {
    const s = this.seg();
    const file = s.lock === "file" ? s.lock_file : this.sb.master_audio;
    if (!file) return this.msg("Set the audio file first.");
    const r = await api.fetchApi(`/h3_director/audio_info?${new URLSearchParams({ file })}`);
    const j = await r.json();
    if (j.error) return this.msg(j.error);
    const left = j.seconds - (s.lock === "file" ? +s.lock_start || 0 : 0) + (this.sel > 0 ? 5 / FPS : 0);
    s.seconds = Math.max(1, Math.min(15, Math.round(left * 100) / 100));
    this.save(); this.render();
    this.msg(`Segment length set to ${fmt(s.seconds)} (audio ${fmt(j.seconds)}` + (left > 15 ? "; capped at 15 s" : "") + ").");
  }

  // ---------------- UI
  msg(t) { if (this.msgEl) this.msgEl.textContent = t; }
  build() {
    css();
    const root = document.createElement("div");
    root.className = "h3d";
    stopEvents(root);
    root.addEventListener("dragover", (e) => { e.preventDefault(); e.stopPropagation(); });
    root.addEventListener("drop", (e) => {
      e.preventDefault(); e.stopPropagation();
      const files = [...(e.dataTransfer?.files || [])].filter((f) => /^(image|audio)\//.test(f.type));
      if (!files.length) return;
      (async () => {
        for (const f of files) { const n = await upload("", f); if (!n) continue; if (f.type.startsWith("image/")) this.addImage(n); else this.addVoiceFile(n); }
        this.save(); this.render();
        this.msg(`Added ${files.length} file(s) to segment ${this.sel + 1}. Click 🔗 on one to use it in every segment.`);
      })().catch((err) => this.msg(String(err)));
    });
    root.innerHTML = `
      <div class="h3d-head"><span class="tot"></span><span class="ch"></span></div>
      <details class="proj" open><summary>⚙ Project settings (all segments)</summary><div class="h3d-box">
        <div class="h3d-row"><label>Resolution</label><select class="preset">${PRESETS.map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select>
          <input class="num pw" type="number" step="32" title="draft width"/>×<input class="num ph" type="number" step="32" title="draft height"/>
          <label>Upscale</label><select class="scale"><option>1x</option><option>1.5x</option><option>2x</option></select></div>
        <div class="h3d-row"><label>Detail</label><select class="psteps">
            <option value="1">Normal (1 refine pass, fastest)</option><option value="2">More (2 passes)</option><option value="3">Most (3 passes, for crashes, crowds, foliage)</option></select>
          <label>Image refs</label><select class="ris"><option value="match">Normal</option><option value="max">Full size (slower)</option></select></div>
      </div></details>
      <div class="h3d-tl"><div class="tlmain">
          <div class="h3d-strip"></div>
          <div class="h3d-audio" title="click to play from here"><canvas class="wave" height="34"></canvas><div class="aover"></div><div class="phead" style="display:none"></div></div>
          <div class="h3d-ruler"></div>
        </div><div class="h3d-add" title="add a segment">+</div></div>
      <div class="h3d-row arow"><label class="sec-l">🎵 Audio track</label><span class="h3d-files amaster"></span>
        <button class="small aplay" title="play / pause the audio track">▶ Play</button><button class="small aseg" title="play only the part under the selected segment">▶ This segment</button>
        <span class="atime"></span>
        <button class="small setmaster">Upload audio…</button><button class="small split" title="cut the timeline into segments of up to 15 s that together cover the whole audio, all lip-synced">✂ Split into segments to fit audio</button>
        <span class="hint ainfo"></span></div>
      <div class="h3d-card">
        <div class="h3d-row"><b class="segtitle"></b><label>Length</label><input class="num sec" type="number" min="1" max="15" step="0.25"/><span class="hint">s</span>
          <span style="flex:1"></span>
          <button class="small up" title="move this segment earlier">◀ Move</button><button class="small down" title="move this segment later">Move ▶</button>
          <button class="small del" title="delete this segment">🗑 Delete</button></div>
        <div class="h3d-row"><label class="sec-l">🖼 Images</label><button class="small addref">+ Add</button>
          <span class="hint">click to use in this segment · 🔗 = every segment · drag files here</span></div>
        <div class="h3d-files spool"></div>
        <div class="h3d-row"><label class="sec-l">🎙 Voices</label><button class="small addvoice">+ Add</button>
          <span class="hint">voice to copy, up to 3 · S1/S2/S3 = whose voice · 🔗 = every segment</span></div>
        <div class="h3d-files svpool"></div>
        <div class="h3d-row"><label class="sec-l">👄 Lip sync</label><label style="font-weight:normal"><input type="checkbox" class="slock"/> follow the audio track</label></div>
        <div class="lockinfo hint"></div>
        <div class="h3d-row"><label class="sec-l">✍ Prompt</label><span style="flex:1"></span>
          <button class="small tpl" title="fill the box with a prompt skeleton, beat times already worked out for this segment's length">Insert starter prompt</button></div>
        <textarea placeholder="Describe this segment. Type @ to insert an image or voice. From segment 2 on, the first ~1.6 s continue the previous segment: 'Insert starter prompt' writes that for you."></textarea>
        <details class="segx"><summary>More options</summary><div class="h3d-box">
          <div class="h3d-row"><label>Detail for this segment</label><select class="steps"><option value="0">Same as project</option><option value="1">Normal (1)</option><option value="2">More (2)</option><option value="3">Most (3)</option></select></div>
          <div class="h3d-row"><label>Seed</label><input class="seed" type="number"/><button class="small dice" title="new random seed">🎲</button>
            <span class="frames hint"></span></div>
          <div class="h3d-row"><label>Note</label><input class="name" placeholder="optional, shown on the timeline"/></div>
        </div></details>
      </div>
      <div class="h3d-row"><button class="go make">▶ Make</button><button class="reroll">🎲 Re-roll</button><button class="ok approve">✓ Approve → next</button></div>
      <div class="h3d-row"><button class="small all">⏩ Make all remaining</button><button class="small stop">■ Stop</button><span style="flex:1"></span>
        <button class="small movie">🎬 Build movie</button><button class="small pmovie">Play movie</button><button class="small ref" title="refresh">↻</button></div>
      <div class="h3d-msg"></div>
      <div class="h3d-ver"></div>
      <div class="h3d-vids"><video class="v1" controls playsinline></video><video class="v2" controls playsinline></video></div>
      <div class="h3d-row"><button class="small imp">Import JSON</button><button class="small exp">Copy JSON</button></div>`;
    const $ = (s) => root.querySelector(s);
    this.$ = $;
    this.root = root;
    this.strip = $(".h3d-strip"); this.msgEl = $(".h3d-msg"); this.ta = $("textarea");
    this.v1 = $(".v1"); this.v2 = $(".v2"); this.v2.style.display = "none";
    const S = () => this.seg(), sv = () => { this.save(); this.render(); };
    const guard = (fn) => async (e) => { try { await fn(e); } catch (err) { this.msg(String(err.message || err)); } };
    // project
    $(".preset").onchange = (e) => {
      const p = PRESETS.find((x) => x[0] === e.target.value);
      this.sb.preset = p[0];
      if (p[2]) { this.sb.width = p[2]; this.sb.height = p[3]; }
      sv();
      if (this.status.clips.length) this.msg("This chain already has clips at the old size: give Save Latent a new folder for the new size.");
    };
    $(".pw").onchange = (e) => { this.sb.width = +e.target.value | 0; this.sb.preset = "custom"; sv(); };
    $(".ph").onchange = (e) => { this.sb.height = +e.target.value | 0; this.sb.preset = "custom"; sv(); };
    $(".scale").onchange = (e) => { this.sb.scale = e.target.value; sv(); };
    $(".psteps").onchange = (e) => { this.sb.steps = +e.target.value || 1; sv(); };
    $(".ris").onchange = (e) => { this.sb.ref_image_size = e.target.value; sv(); };
    $(".addref").onclick = guard(async () => { const n = await upload("image/*"); if (n) { this.addImage(n); sv(); } });
    $(".addvoice").onclick = guard(async () => { const n = await upload("audio/*"); if (n) { this.addVoiceFile(n); sv(); } });
    $(".setmaster").onclick = guard(async () => { const n = await upload("audio/*"); if (n) { this.sb.master_audio = n; this.sb.master_offset = 0; sv(); } });
    // segment
    $(".name").oninput = (e) => { S().name = e.target.value; this.save(); this.renderStrip(); };
    $(".sec").onchange = (e) => { S().seconds = Math.max(1, Math.min(15, +e.target.value || 5)); sv(); };
    $(".steps").onchange = (e) => { S().steps = +e.target.value || 0; sv(); };
    $(".seed").onchange = (e) => { S().seed = +e.target.value | 0; this.save(); };
    $(".dice").onclick = () => { S().seed = randSeed(); sv(); };
    $(".tpl").onclick = () => this.template();
    this.ta.oninput = (e) => { S().prompt = e.target.value; this.save(); this.atCheck(); };
    this.ta.addEventListener("keydown", (e) => this.atKey(e));
    this.ta.addEventListener("blur", () => setTimeout(() => this.atClose(), 150));
    $(".up").onclick = () => this.move(-1);
    $(".down").onclick = () => this.move(1);
    $(".del").onclick = () => this.remove(this.sel + 1);
    $(".slock").onchange = (e) => {
      S().lock = e.target.checked ? "master" : "off";
      sv();
      if (e.target.checked && !this.sb.master_audio) this.msg("Upload the audio track under the timeline first.");
    };
    $(".split").onclick = guard(() => this.splitToAudio());
    $(".aplay").onclick = () => { const a = this.player(); if (!a) return; if (a.paused) { this.stopAt = null; a.play(); } else a.pause(); };
    $(".aseg").onclick = () => {
      const a = this.player(); if (!a) return;
      const i = this.sel + 1, st = this.segStart(i);
      a.currentTime = st; this.stopAt = st + this.film(i, this.seg().seconds) / FPS; a.play();
    };
    $(".h3d-audio").addEventListener("click", (e) => {
      const a = this.player(); if (!a || !this.span) return;
      const r = e.currentTarget.getBoundingClientRect();
      a.currentTime = Math.max(0, ((e.clientX - r.left) / r.width) * this.span + (+this.sb.master_offset || 0));
      this.stopAt = null; a.play();
    });
    $(".h3d-add").onclick = () => this.add();
    const au = $(".h3d-audio");
    au.addEventListener("dragover", (e) => { e.preventDefault(); e.stopPropagation(); });
    au.addEventListener("drop", guard(async (e) => {
      e.preventDefault(); e.stopPropagation();
      const f = [...(e.dataTransfer?.files || [])].find((x) => x.type.startsWith("audio/"));
      if (f) { const n = await upload("", f); if (n) { this.sb.master_audio = n; this.sb.master_offset = 0; sv(); } }
    }));
    // run
    $(".make").onclick = () => this.generate(this.sel + 1, false);
    $(".reroll").onclick = () => this.generate(this.sel + 1, true);
    $(".approve").onclick = () => this.approve(this.sel + 1);
    $(".all").onclick = () => this.makeAll();
    $(".stop").onclick = () => { this.auto = false; api.interrupt?.(); this.msg("Stopping…"); };
    $(".movie").onclick = () => this.buildMovie();
    $(".pmovie").onclick = () => { this.compare = null; this.play(this.status.videos?.movie); };
    $(".ref").onclick = () => this.refresh();
    $(".exp").onclick = async () => { await navigator.clipboard.writeText(JSON.stringify(this.sb, null, 1)); this.msg("Storyboard copied."); };
    $(".imp").onclick = () => {
      const t = prompt("Paste a storyboard JSON ({\"segments\": [...]} or a list of segments):");
      if (!t) return;
      try {
        const d = JSON.parse(t);
        widget(this.node, "storyboard").value = JSON.stringify(Array.isArray(d) ? { segments: d } : d);
        this.sel = 0; this.load(); this.msg(`Imported ${this.sb.segments.length} segments.`);
      } catch (e) { this.msg("Not valid JSON: " + e.message); }
    };
  }
  move(d) {
    const s = this.sb.segments, j = this.sel + d;
    if (j < 0 || j >= s.length) return;
    [s[this.sel], s[j]] = [s[j], s[this.sel]];
    this.sel = j; this.save(); this.render();
  }
  add() { this.sb.segments.push(this.blank()); this.sel = this.sb.segments.length - 1; this.save(); this.render(); this.ta.focus(); }
  remove(i) {
    if (this.sb.segments.length <= 1) return;
    if (this.made(i) && !confirm(`Segment ${i} was already made. Remove it from the storyboard anyway?`)) return;
    this.sb.segments.splice(i - 1, 1);
    this.sel = Math.max(0, Math.min(this.sel, this.sb.segments.length - 1));
    this.save(); this.render();
  }
  setVideo(el, v) {
    if (!v) { el.removeAttribute("src"); el.style.display = "none"; return; }
    const src = viewUrl(v);
    if (el.getAttribute("src") !== src) el.src = src;
    el.style.display = "";
  }
  play(v) { this.setVideo(this.v1, v); this.setVideo(this.v2, null); }
  fileChip(name, onX, isImg, onShare) {
    const d = document.createElement("span");
    d.className = "h3d-file";
    d.title = name;
    d.innerHTML = isImg ? `<img src="${inputUrl(name)}"/>` : `<span class="nm">${esc(name.split("/").pop())}</span>`;
    if (onShare) { const sh = document.createElement("span"); sh.className = "sh"; sh.textContent = "🔗"; d.style.paddingRight = "30px"; sh.title = "share: use this in every segment"; sh.onclick = onShare; d.appendChild(sh); }
    if (onX) { const x = document.createElement("span"); x.className = "x"; x.textContent = "×"; x.onclick = onX; d.appendChild(x); }
    return d;
  }
  voiceChips(box, list, shareable) {
    box.innerHTML = "";
    list.forEach((v, k) => {
      const chip = this.fileChip(v.file, () => { list.splice(k, 1); this.save(); this.render(); }, false, shareable ? () => this.shareVoice(v) : null);
      const sel = document.createElement("select");
      sel.title = "whose voice";
      sel.style.cssText = "margin-left:4px;padding:0 2px;font-size:10.5px";
      sel.innerHTML = [1, 2, 3].map((n) => `<option value="${n}">S${n}</option>`).join("");
      sel.value = String(v.subject || k + 1);
      sel.onchange = () => { v.subject = +sel.value; this.save(); };
      chip.insertBefore(Object.assign(document.createElement("b"), { textContent: `A${k + 1} ` }), chip.firstChild);
      chip.insertBefore(sel, chip.lastChild);
      chip.style.maxWidth = "240px";
      box.appendChild(chip);
    });
  }
  fill(box, names, onRemove, isImg, onShare) {
    box.innerHTML = "";
    (names || []).forEach((n, k) => n && box.appendChild(this.fileChip(n, () => onRemove(k), isImg, onShare ? () => onShare(n) : null)));
  }
  // ---------------- @ picker: type @ in the prompt to insert <Picture k> / <Audio k>
  atItems() {
    const s = this.sb.segments[this.sel] || {};
    const wired = (this.node.inputs || []).filter((x) => /^image_\d$/.test(x.name) && x.link != null).length;
    const refs = this.segRefs(s);
    const items = [];
    for (let k = 0; k < wired; k++) items.push({ tag: `<Picture ${k + 1}>`, label: `Picture ${k + 1} (wired image)` });
    refs.forEach((n, k) => items.push({ tag: `<Picture ${wired + k + 1}>`, label: `Picture ${wired + k + 1}`, img: n }));
    const voices = this.segVoices(s);
    voices.forEach((v, k) => items.push({ tag: `<Audio ${k + 1}>`, label: `Audio ${k + 1} · S${v.subject || k + 1} voice`, file: v.file }));
    return items;
  }
  atCheck() {
    const ta = this.ta, before = ta.value.slice(0, ta.selectionStart);
    const m = before.match(/@([\w ]{0,12})$/);
    if (!m) return this.atClose();
    const q = m[1].toLowerCase().replace(/\s+/g, "");
    const items = this.atItems().filter((it) => it.label.toLowerCase().replace(/\s+/g, "").includes(q) || it.tag.toLowerCase().replace(/\s+/g, "").includes(q)
      || (q.startsWith("image") && it.tag.startsWith("<Picture") && it.tag.includes(q.slice(5))));
    if (!items.length) return this.atClose();
    this.at = { start: before.length - m[0].length, items, on: 0 };
    this.atDraw();
  }
  atDraw() {
    if (!this.atEl) { this.atEl = document.createElement("div"); this.atEl.className = "h3d-at"; this.root.appendChild(this.atEl); }
    const el = this.atEl, { items, on } = this.at;
    el.innerHTML = "";
    items.forEach((it, k) => {
      const row = document.createElement("div");
      if (k === on) row.className = "on";
      row.innerHTML = (it.img ? `<img src="${inputUrl(it.img)}"/>` : `<span class="ai">${it.file ? "🎙" : "🖼"}</span>`)
        + `<span><b>${esc(it.tag)}</b><br><span style="opacity:.7;font-size:10.5px">${esc(it.file ? it.file.split("/").pop() : it.label)}</span></span>`;
      row.onmousedown = (e) => { e.preventDefault(); this.atPick(k); };
      el.appendChild(row);
    });
    const r = this.ta.getBoundingClientRect(), rr = this.root.getBoundingClientRect(), z = rr.width / this.root.offsetWidth || 1;
    el.style.left = `${(r.left - rr.left) / z + 8}px`;
    el.style.top = `${(r.top - rr.top) / z + 24}px`;
  }
  atKey(e) {
    if (!this.at) return;
    const n = this.at.items.length;
    if (e.key === "ArrowDown") { this.at.on = (this.at.on + 1) % n; this.atDraw(); }
    else if (e.key === "ArrowUp") { this.at.on = (this.at.on + n - 1) % n; this.atDraw(); }
    else if (e.key === "Enter" || e.key === "Tab") this.atPick(this.at.on);
    else if (e.key === "Escape") this.atClose();
    else return;
    e.preventDefault();
  }
  atPick(k) {
    const ta = this.ta, it = this.at.items[k], end = ta.selectionStart;
    ta.value = ta.value.slice(0, this.at.start) + it.tag + ta.value.slice(end);
    const pos = this.at.start + it.tag.length;
    ta.setSelectionRange(pos, pos);
    this.sb.segments[this.sel].prompt = ta.value; this.save();
    this.atClose(); ta.focus();
  }
  atClose() { this.at = null; if (this.atEl) { this.atEl.remove(); this.atEl = null; } }
  addVoiceFile(n) {
    const sb = this.sb, s = this.seg();
    if (!sb.vpool.some((v) => v.file === n)) sb.vpool.push({ file: n, subject: Math.min(3, this.segVoices(s).length + 1) });
    if (this.segVoices(s).length >= 3) return this.msg("Added to the library; this segment already uses 3 voices (the most H3 takes).");
    if (!s.vpick.includes(n) && !sb.vshared.includes(n)) s.vpick.push(n);
  }
  toggleVoice(f) {
    const sb = this.sb, s = this.seg();
    if (sb.vshared.includes(f)) return this.msg("This voice is used in every segment. Click its 🔗 to stop sharing it first.");
    if (s.vpick.includes(f)) s.vpick = s.vpick.filter((x) => x !== f);
    else { if (this.segVoices(s).length >= 3) return this.msg("H3 takes at most 3 voices per segment."); s.vpick.push(f); }
    this.save(); this.render();
  }
  shareVoiceFile(f) {
    const sb = this.sb, k = sb.vshared.indexOf(f);
    if (k >= 0) { sb.vshared.splice(k, 1); const s = this.seg(); if (!s.vpick.includes(f)) s.vpick.push(f); this.msg("Voice no longer shared; only this segment keeps it."); }
    else { sb.vshared.push(f); for (const x of sb.segments) x.vpick = x.vpick.filter((y) => y !== f); this.msg("Voice shared: every segment uses it."); }
    this.save(); this.render();
  }
  removeVoiceFile(f) {
    const sb = this.sb;
    sb.vpool = sb.vpool.filter((v) => v.file !== f); sb.vshared = sb.vshared.filter((x) => x !== f);
    for (const x of sb.segments) x.vpick = x.vpick.filter((y) => y !== f);
    this.save(); this.render();
  }
  renderVPool(box, s) {
    box.innerHTML = "";
    if (!this.sb.vpool.length) { box.innerHTML = `<span class="hint">no voices yet</span>`; return; }
    const used = this.segVoices(s).map((v) => v.file);
    for (const v of this.sb.vpool) {
      const shared = this.sb.vshared.includes(v.file), k = used.indexOf(v.file);
      const chip = this.fileChip(v.file, () => this.removeVoiceFile(v.file), false, () => this.shareVoiceFile(v.file));
      chip.classList.add("pick", "aud"); if (k >= 0) chip.classList.add("on"); if (shared) chip.classList.add("shared");
      chip.style.maxWidth = "250px";
      chip.title = `${v.file}\n` + (k >= 0 ? `<Audio ${k + 1}> in this segment` : "not used in this segment (click to use)") + (shared ? " · every segment" : "");
      const tag = Object.assign(document.createElement("b"), { textContent: k >= 0 ? `A${k + 1} ` : "🎙 " });
      chip.insertBefore(tag, chip.firstChild);
      const sel = document.createElement("select");
      sel.title = "whose voice: Subject 1, 2 or 3 in the prompt";
      sel.style.cssText = "margin-left:4px;padding:0 2px;font-size:10.5px";
      sel.innerHTML = [1, 2, 3].map((n) => `<option value="${n}">S${n}</option>`).join("");
      sel.value = String(v.subject || 1);
      sel.onclick = (e) => e.stopPropagation();
      sel.onchange = () => { v.subject = +sel.value; this.save(); };
      chip.insertBefore(sel, chip.querySelector(".sh"));
      chip.onclick = (e) => { if (e.target === chip || e.target === tag || e.target.nodeType === 3 || e.target.classList.contains("nm")) this.toggleVoice(v.file); };
      box.appendChild(chip);
    }
  }
  addImage(n) {
    const sb = this.sb, s = this.seg();
    if (!sb.pool.includes(n)) sb.pool.push(n);
    if (!s.pick.includes(n) && !sb.refs.includes(n)) s.pick.push(n);
  }
  shareRef(name) {
    const sb = this.sb, k = sb.refs.indexOf(name);
    if (k >= 0) {
      sb.refs.splice(k, 1);
      const s = this.seg(); if (!s.pick.includes(name)) s.pick.push(name);
      this.msg(`${name.split("/").pop()} is no longer shared; only segment ${this.sel + 1} keeps it.`);
    } else {
      sb.refs.push(name);
      for (const x of sb.segments) x.pick = x.pick.filter((n) => n !== name);
      this.msg(`${name.split("/").pop()} is shared: every segment uses it.`);
    }
    this.save(); this.render();
  }
  toggleRef(name) {
    const sb = this.sb, s = this.seg();
    if (sb.refs.includes(name)) return this.msg("This image is shared with every segment. Click its 🔗 to unshare it first.");
    if (s.pick.includes(name)) s.pick = s.pick.filter((n) => n !== name);
    else { if (this.segRefs(s).length >= 9) return this.msg("H3 takes at most 9 reference images per segment."); s.pick.push(name); }
    this.save(); this.render();
  }
  removeImage(name) {
    const sb = this.sb;
    sb.pool = sb.pool.filter((n) => n !== name); sb.refs = sb.refs.filter((n) => n !== name);
    for (const x of sb.segments) x.pick = x.pick.filter((n) => n !== name);
    this.save(); this.render();
  }
  renderPool(box, s) {
    box.innerHTML = "";
    const used = this.segRefs(s), wired = (this.node.inputs || []).filter((x) => /^image_\d$/.test(x.name) && x.link != null).length;
    if (!this.sb.pool.length) { box.innerHTML = `<span style="opacity:.6;font-size:11px">no images yet</span>`; return; }
    for (const n of this.sb.pool) {
      const shared = this.sb.refs.includes(n), k = used.indexOf(n);
      const chip = this.fileChip(n, () => this.removeImage(n), true, () => this.shareRef(n));
      chip.classList.add("pick"); if (k >= 0) chip.classList.add("on"); if (shared) chip.classList.add("shared");
      chip.title = `${n}\n` + (k >= 0 ? `<Picture ${wired + k + 1}> in this segment` : "not used in this segment") + (shared ? " · shared with every segment" : "");
      if (k >= 0) chip.appendChild(Object.assign(document.createElement("b"), { className: "pn", textContent: `P${wired + k + 1}` }));
      chip.querySelector("img").onclick = () => this.toggleRef(n);
      box.appendChild(chip);
    }
  }
  shareVoice(v) {
    const lists = [this.sb.voices, ...this.sb.segments.map((s) => s.voice).filter(Array.isArray)];
    let full = 0;
    for (const list of lists) {
      if (list.some((x) => x.file === v.file)) continue;
      if (list.length >= 3) { full++; continue; }
      list.push({ file: v.file, subject: v.subject || 1 });
    }
    this.save(); this.render();
    this.msg(`Shared voice ${v.file.split("/").pop()} with every segment` + (full ? ` (${full} list(s) already had 3 voices; skipped).` : "."));
  }
  segStart(i) { return this.sb.segments.slice(0, i - 1).reduce((a, x, k) => a + this.kept(k + 1, x.seconds), 0) / FPS + (+this.sb.master_offset || 0); }
  renderStrip() {
    const segs = this.sb.segments, sb = this.sb;
    const total = segs.reduce((a, s, k) => a + this.film(k + 1, s.seconds), 0) / FPS;
    const adur = sb.master_audio ? this.audioDur(sb.master_audio) : 0;
    this.$(".tot").textContent = `${segs.length} segments · video ${fmt(total)}` + (sb.master_audio ? ` · audio ${adur ? fmt(adur) : "…"}` : "") + ` · ${sb.width}×${sb.height} ×${(sb.scale || "2x").replace("x", "")}`;
    this.$(".ch").textContent = this.chain() ? `chain: ${this.chain()}` : "no Motion Context Save Latent found";
    const span = Math.max(total, adur || 0, 1);
    this.span = span;
    this.$(".aplay").style.display = this.$(".aseg").style.display = sb.master_audio ? "" : "none";
    this.strip.innerHTML = "";
    segs.forEach((s, k) => {
      const i = k + 1, el = document.createElement("div"), made = this.made(i);
      const mine = this.status.clips.find((x) => x.index === i);
      const stale = made && this.status.clips.some((c) => c.index < i && c.mtime > mine.mtime);
      el.className = "h3d-seg" + (this.running === i ? " run" : this.okSet.has(i) ? " ok" : stale ? " stale" : made ? " made" : "") + (k === this.sel ? " sel" : "");
      const len = this.film(i, s.seconds) / FPS;
      el.style.width = `${(len / span) * 100}%`;
      const state = this.running === i ? "running" : this.okSet.has(i) ? "approved" : stale ? "older than the segment before it: remake" : made ? "made, not approved" : "not made";
      const icons = (s.lock && s.lock !== "off" ? "👄" : "") + (this.segVoices(s).length ? "🎙" : "") + ((s.pick || []).length ? "🖼" : "");
      const st = this.segStart(i) - (+sb.master_offset || 0);
      el.title = `Segment ${i}${s.name ? ` · ${s.name}` : ""}\n${fmt(st)} – ${fmt(st + len)} in the film\n${state}${this.versions(i).length ? `\n${this.versions(i).length} older take(s)` : ""}`;
      el.innerHTML = `<span class="ic">${icons}</span><div class="t">${i}${s.name ? ". " + esc(s.name) : ""}</div><div class="d">${fmt(len)}${this.okSet.has(i) ? " ✓" : ""}</div>`;
      el.onclick = () => { this.sel = k; this.compare = null; this.render(); };
      this.strip.appendChild(el);
    });
    // ruler
    const ruler = this.$(".h3d-ruler"), stepT = span > 90 ? 15 : span > 40 ? 10 : 5;
    ruler.innerHTML = "";
    for (let t = 0; t <= span + 0.001; t += stepT) {
      const m = document.createElement("span"); m.style.left = `${(t / span) * 100}%`; m.textContent = `${t}s`; ruler.appendChild(m);
    }
    this.drawAudio(span, total, adur);
  }
  player() {
    const f = this.sb.master_audio;
    if (!f) return null;
    if (!this.audio || this.audioFile !== f) {
      this.audio?.pause();
      this.audio = new Audio(inputUrl(f)); this.audioFile = f;
      const tick = () => {
        const a = this.audio; if (!a || !this.root?.isConnected) return;
        if (this.stopAt != null && a.currentTime >= this.stopAt) { a.pause(); this.stopAt = null; }
        const ph = this.$(".phead"), t = a.currentTime - (+this.sb.master_offset || 0);
        ph.style.display = this.span && (a.currentTime > 0 || !a.paused) ? "block" : "none"; ph.style.left = `${(t / (this.span || 1)) * 100}%`;
        const at = `${a.currentTime.toFixed(1).padStart(5, " ")} / ${(this.adurs?.[this.audioFile] || 0).toFixed(1)} s`;
        if (this.$(".atime").textContent !== at) this.$(".atime").textContent = at;
        const pl = a.paused ? "▶ Play" : "⏸ Pause"; if (this.$(".aplay").textContent !== pl) this.$(".aplay").textContent = pl;
        if (!a.paused && !this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; tick(); });
      };
      for (const ev of ["play", "pause", "seeked", "ended", "timeupdate"]) this.audio.addEventListener(ev, tick);
    }
    return this.audio;
  }
  audioDur(file) {
    this.adurs ??= {};
    if (this.adurs[file] == null) {
      this.adurs[file] = 0;
      this.loadPeaks(file).then(() => this.renderStrip()).catch((e) => this.msg("Could not read the audio: " + e));
    }
    return this.adurs[file];
  }
  async loadPeaks(file) {
    const buf = await (await fetch(inputUrl(file))).arrayBuffer();
    const ac = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 2, 44100);
    const ab = await ac.decodeAudioData(buf);
    const ch = ab.getChannelData(0), N = 1200, per = Math.max(1, Math.floor(ch.length / N)), peaks = new Float32Array(N);
    for (let k = 0; k < N; k++) { let m = 0; for (let j = k * per, e = Math.min(ch.length, j + per); j < e; j++) { const v = Math.abs(ch[j]); if (v > m) m = v; } peaks[k] = m; }
    this.peaks ??= {}; this.peaks[file] = peaks; this.adurs[file] = ab.duration;
  }
  drawAudio(span, total, adur) {
    const box = this.$(".h3d-audio"), cv = this.$(".wave"), sb = this.sb;
    box.style.display = sb.master_audio ? "" : "none";
    const info = this.$(".ainfo");
    if (!sb.master_audio) { info.textContent = "upload a recording to lip-sync the film to it (or drop an audio file here)"; return; }
    const W = Math.max(50, box.clientWidth || 500), H = 34;
    cv.width = W; cv.style.width = "100%";
    const g = cv.getContext("2d"); g.clearRect(0, 0, W, H);
    const off = +sb.master_offset || 0, peaks = this.peaks?.[sb.master_audio];
    const x = (t) => (t / span) * W;
    // lip-synced segments: tint their slice of the audio
    sb.segments.forEach((s, k) => {
      const i = k + 1, a = this.segStart(i) - off, b = a + this.film(i, s.seconds) / FPS;
      if (s.lock === "master") { g.fillStyle = k === this.sel ? "#3d5f8f" : "#2b3f5c"; g.fillRect(x(a), 0, x(b) - x(a), H); }
      g.fillStyle = "#888"; g.fillRect(Math.round(x(b)) - 1, 0, 1, H);
    });
    if (peaks && adur) {
      g.fillStyle = "#9fd0a0";
      const aw = x(adur - off);
      for (let px = 0; px < aw; px++) {
        const t = off + (px / W) * span, k = Math.min(peaks.length - 1, Math.floor((t / adur) * peaks.length));
        const h = Math.max(1, peaks[k] * (H - 4)); g.fillRect(px, (H - h) / 2, 1, h);
      }
    }
    const over = this.$(".aover");
    if (adur) {
      const diff = total - (adur - off);
      info.textContent = Math.abs(diff) < 0.75 ? `video ${fmt(total)} covers the audio (${fmt(adur - off)})`
        : diff < 0 ? `audio ${fmt(adur - off)} · video ${fmt(total)}: ${fmt(-diff)} of audio has no video yet`
        : `video ${fmt(total)} runs ${fmt(diff)} past the end of the audio (${fmt(adur - off)})`;
      over.style.left = `${(Math.min(total, adur - off) / span) * 100}%`;
      over.style.width = `${(Math.abs(total - (adur - off)) / span) * 100}%`;
      over.style.display = Math.abs(diff) < 0.75 ? "none" : "";
    } else info.textContent = "reading the audio…";
  }
  async splitToAudio() {
    const sb = this.sb, file = sb.master_audio;
    if (!file) return this.msg("Upload the audio track first.");
    let dur = this.adurs?.[file];
    if (!dur) { await this.loadPeaks(file); dur = this.adurs[file]; }
    dur -= +sb.master_offset || 0;
    // the film is 5 + 17·U frames long (segment 1 keeps 17n+5, every later one 17n): cover the audio, max 21 units (~15 s) a segment
    const U = Math.max(3, Math.ceil((dur * FPS - 5 - 17) / 17)), MAX = 21, MIN = 3;   // + the last clip's 17-frame tail
    const units = [];
    let left = U;
    while (left > 0) { const u = Math.min(MAX, left); units.push(u); left -= u; }
    if (units.length > 1 && units[units.length - 1] < MIN) { const need = MIN - units[units.length - 1]; units[units.length - 1] += need; units[units.length - 2] -= need; }
    const segs = sb.segments;
    const busy = segs.slice(units.length).filter((x) => (x.prompt || "").trim());
    if (busy.length) return this.msg(`The audio needs ${units.length} segment(s), but segments after ${units.length} already have prompts. Delete or move them first.`);
    const changed = segs.slice(0, units.length).some((x, k) => this.made(k + 1) && this.kept(k + 1, x.seconds) !== (k === 0 ? 17 * units[k] + 5 : 17 * units[k]));
    if (changed && !confirm("Some segments already made will change length and must be made again. Continue?")) return;
    sb.segments = segs.slice(0, units.length);
    while (sb.segments.length < units.length) sb.segments.push(this.blank());
    sb.segments.forEach((x, k) => { x.seconds = Math.round(((17 * units[k] + 5) / FPS) * 1000) / 1000; x.lock = "master"; });
    this.sel = Math.min(this.sel, sb.segments.length - 1);
    this.save(); this.render();
    const total = sb.segments.reduce((a, x, k) => a + this.film(k + 1, x.seconds), 0) / FPS;
    this.msg(`Split into ${units.length} segment(s): ${sb.segments.map((x, k) => fmt(this.film(k + 1, x.seconds) / FPS)).join(" + ")} = ${fmt(total)} for ${fmt(dur)} of audio. All lip-synced.`);
  }
  render() {
    if (!this.root) return;
    const $ = this.$, sb = this.sb, s = this.seg(), i = this.sel + 1;
    this.renderStrip();
    const setv = (el, v) => { if (document.activeElement !== el) el.value = v; };
    // project
    setv($(".preset"), sb.preset || "custom"); setv($(".pw"), sb.width); setv($(".ph"), sb.height);
    setv($(".scale"), sb.scale || "2x"); setv($(".psteps"), String(sb.steps || 1)); setv($(".ris"), sb.ref_image_size || "match");
    this.fill($(".amaster"), sb.master_audio ? [sb.master_audio] : [], () => { sb.master_audio = ""; this.save(); this.render(); });
    $(".setmaster").textContent = sb.master_audio ? "Replace…" : "Upload audio…";
    $(".split").style.display = sb.master_audio ? "" : "none";
    // segment
    $(".segtitle").textContent = `Segment ${i}`;
    setv($(".name"), s.name || ""); setv($(".sec"), s.seconds); setv($(".steps"), String(s.steps || 0)); setv($(".seed"), s.seed);
    $(".frames").textContent = `${this.made_len(i, s.seconds)} frames generated · ${this.film(i, s.seconds)} kept in the film`;
    if (document.activeElement !== this.ta) this.ta.value = s.prompt || "";
    this.renderPool($(".spool"), s);
    this.renderVPool($(".svpool"), s);
    $(".slock").checked = !!s.lock && s.lock !== "off";
    let info = "";
    if (s.lock === "master") {
      const st = this.segStart(i);
      info = sb.master_audio ? `Uses the audio track from ${fmt(st)} to ${fmt(st + this.film(i, s.seconds) / FPS)}. The mouth follows it; H3 adds no sound of its own.`
        : "Upload the audio track under the timeline first.";
    } else if (s.lock === "file") info = `Follows its own file ${s.lock_file || ""} (older setup). Untick and tick again to use the audio track instead.`;
    $(".lockinfo").textContent = info;
    // buttons
    const busy = this.running != null;
    $(".make").disabled = busy || (i > 1 && !this.made(i - 1));
    $(".make").textContent = this.made(i) ? `▶ Remake ${i}` : `▶ Make ${i}`;
    $(".reroll").disabled = busy || (i > 1 && !this.made(i - 1));
    $(".approve").disabled = busy || !this.made(i);
    $(".all").disabled = busy;
    // versions
    const vers = this.versions(i), vbox = $(".h3d-ver");
    vbox.innerHTML = "";
    if (vers.length) {
      vbox.appendChild(Object.assign(document.createElement("span"), { textContent: "older takes:" }));
      for (const v of vers) {
        const c = document.createElement("span");
        c.className = "v" + (this.compare?.id === v.id ? " on" : "");
        c.textContent = `${v.id}${v.seed != null ? ` · s${v.seed}` : ""}`;
        c.title = "click: compare with the current take";
        c.onclick = () => { this.compare = this.compare?.id === v.id ? null : v; this.render(); };
        vbox.appendChild(c);
      }
      if (this.compare) {
        const b = document.createElement("button");
        b.className = "small"; b.textContent = `use ${this.compare.id}`;
        b.onclick = () => this.restore(i, this.compare);
        vbox.appendChild(b);
      }
    }
    this.setVideo(this.v1, this.video(i));
    this.setVideo(this.v2, this.compare?.video || null);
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
      const dw = this.addDOMWidget("h3_director", "H3DIRECTOR", desk.root, { serialize: false, getMinHeight: () => 640 });
      if (dw) dw.serialize = false;              // keep it out of widgets_values so saved workflows stay aligned
      this.size = [Math.max(this.size[0], 560), Math.max(this.size[1], 900)];
      return r;
    };
    const configured = nodeType.prototype.onConfigure;
    nodeType.prototype.onConfigure = function () {
      const r = configured?.apply(this, arguments);
      this.__h3desk?.load();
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
