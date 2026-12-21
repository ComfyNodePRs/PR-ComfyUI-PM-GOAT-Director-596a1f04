"""H3 Director Desk.

One node holds the whole storyboard of a long take: global settings (resolution, reference images, voice reference,
master audio) and a list of segments, each with its own prompt, length in seconds, seed, refine steps, and optional
reference-image / voice / audio-lock overrides. Wire H3 Motion Context Load Latent's `shot` output into it: it builds
the Reference to Video conditioning and empty AV latent of the segment being made, so the rest of the graph is fixed.

H3 Director Audio Lock goes between H3 Motion Context and the sampler. On a segment set to lock its audio it puts the
exact audio slice into the latent and keeps it clean (H3 only draws the picture, lip-synced to it), while keeping the
Motion Context hold mask on the video, so the join stays held. On other segments it passes everything through.
"""
import glob
import json
import os
import shutil
import time

import numpy as np
import torch
import torch.nn.functional as F
from PIL import Image, ImageOps

import comfy.nested_tensor
import folder_paths

FPS_DEFAULT = 24


# ---------------------------------------------------------------- timing

def base_frames(seconds, fps=FPS_DEFAULT):
    """H3 clips are 17n+5 frames long. Pick the closest one to the asked duration."""
    n = max(1, round((float(seconds) * fps - 5) / 17))
    return 17 * n + 5


def held_frames(shot, context_length):
    """Frames at the head of a clip that are the previous clip's (Motion Context holds them; the movie trims them)."""
    return 0 if shot <= 1 else int(context_length)


def clip_length(shot, seconds, fps, context_length, geiru_drop):
    """Frames to generate: the held head, the new frames, and the 17 Geiru-drop frames the next clip remakes.
    H3 needs 17n+5 frames, so from segment 2 on the new part is 5 frames shorter than the asked length."""
    extra = 0 if shot <= 1 else int(context_length) - 5
    return base_frames(seconds, fps) + extra + (17 if geiru_drop else 0)


def kept_frames(shot, seconds, fps):
    """Frames a segment adds to the finished movie."""
    return base_frames(seconds, fps) - (0 if shot <= 1 else 5)


def segment_start(segs, shot, fps):
    """Where a segment starts in the finished movie, in seconds."""
    return sum(kept_frames(k + 1, s.get("seconds", 5), fps) for k, s in enumerate(segs[:shot - 1])) / fps


# ---------------------------------------------------------------- files

def _input_path(name):
    if not name:
        return None
    p = folder_paths.get_annotated_filepath(name)
    if not p or not os.path.isfile(p):
        raise ValueError(f"H3 Director Desk: input file not found: {name}")
    return p


def load_image(name):
    img = ImageOps.exif_transpose(Image.open(_input_path(name))).convert("RGB")
    return torch.from_numpy(np.asarray(img).astype(np.float32) / 255.0)[None]


def load_audio(name):
    from comfy_extras.nodes_audio import load
    wav, sr = load(_input_path(name))
    return {"waveform": wav.unsqueeze(0), "sample_rate": sr}


def slice_audio(audio, start_s, dur_s):
    """A slice of an AUDIO dict; parts before 0 or past the end are silence, so the slice is always dur_s long."""
    wav, sr = audio["waveform"], int(audio["sample_rate"])
    a, n = int(round(start_s * sr)), int(round(dur_s * sr))
    out = torch.zeros(wav.shape[0], wav.shape[1], n, dtype=wav.dtype)
    src_a, src_b = max(0, a), min(wav.shape[-1], a + n)
    if src_b > src_a:
        out[..., src_a - a:src_b - a] = wav[..., src_a:src_b]
    return {"waveform": out, "sample_rate": sr}


def parse(storyboard):
    try:
        data = json.loads(storyboard or "{}")
    except json.JSONDecodeError as e:
        raise ValueError(f"H3 Director Desk: the storyboard is not valid JSON ({e})")
    if isinstance(data, list):
        data = {"segments": data}
    return data if isinstance(data, dict) else {"segments": []}


def _voice_list(v):
    """A voice setting as [{"file", "subject"}]: a list of those, or one file name (older storyboards)."""
    if isinstance(v, str):
        return [{"file": v, "subject": 1}] if v and v not in ("default", "none") else []
    return [x for x in (v or []) if isinstance(x, dict) and x.get("file")]


def voices_for(sb, seg, wired=None):
    """[(AUDIO, subject)] for a segment: its own voices, none, or the project's (else the wired voice input)."""
    mode = seg.get("voice", "default") or "default"
    if mode == "none":
        return []
    chosen = _voice_list(mode) if mode != "default" else (_voice_list(sb.get("voices")) or _voice_list(sb.get("voice", "")))
    if chosen:
        return [(load_audio(v["file"]), max(1, int(v.get("subject", k + 1) or k + 1))) for k, v in enumerate(chosen)]
    return [(wired, 1)] if (mode == "default" and wired is not None) else []


# ---------------------------------------------------------------- nodes

class H3DirectorDesk:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "clip": ("CLIP",),
                "shot": ("INT", {"forceInput": True, "tooltip": "The segment being made, counting from 1. Wire "
                                 "H3 Motion Context Load Latent's `shot` output here."}),
                "storyboard": ("STRING", {"multiline": True, "default": json.dumps({"segments": []}),
                                          "tooltip": "Edited in the panel."}),
                "context_length": ("INT", {"default": 39, "min": 1, "max": 200, "tooltip": "Must match H3 Motion "
                                           "Context's context_length (the panel copies it before every run)."}),
                "geiru_drop": ("BOOLEAN", {"default": True, "tooltip": "Must match H3 Motion Context's geiru_drop "
                                           "(the panel copies it before every run)."}),
                "fps": ("INT", {"default": FPS_DEFAULT, "min": 1, "max": 60}),
            },
            "optional": {
                "vae": ("VAE", {"tooltip": "Video VAE: reference images condition the picture, not only the text."}),
                "audio_vae": ("VAE", {"tooltip": "Audio VAE: needed for voice references."}),
                "image_1": ("IMAGE", {"tooltip": "Wired reference images come before the panel's ones: <Picture 1>…"}),
                "image_2": ("IMAGE",),
                "image_3": ("IMAGE",),
                "voice": ("AUDIO", {"tooltip": "Voice-timbre reference for S1, used when the panel sets none."}),
                "lock_audio": ("AUDIO", {"tooltip": "Master track for audio lock, used when the panel sets none."}),
            },
        }

    RETURN_TYPES = ("CONDITIONING", "LATENT", "INT", "STRING", "H3_SEGMENT", "INT", "INT", "INT")
    RETURN_NAMES = ("positive", "latent", "seed", "prompt", "segment", "width", "height", "length")
    FUNCTION = "pick"
    CATEGORY = "MiniMax H3/Motion Context"
    DESCRIPTION = ("Storyboard for a chained H3 long take: builds the Reference to Video conditioning and latent of "
                   "the segment being made. Make, re-roll and approve one segment at a time from its panel.")

    def pick(self, clip, shot, storyboard, context_length, geiru_drop, fps, vae=None, audio_vae=None,
             image_1=None, image_2=None, image_3=None, voice=None, lock_audio=None):
        sb = parse(storyboard)
        segs = sb.get("segments", [])
        shot = max(1, int(shot))
        if shot > len(segs):
            raise ValueError(f"H3 Director Desk: segment {shot} is not in the storyboard yet "
                             f"({len(segs)} segments). Add it in the panel first.")
        seg = segs[shot - 1]
        prompt = (seg.get("prompt") or "").strip()
        if not prompt:
            raise ValueError(f"H3 Director Desk: segment {shot} ({seg.get('name', '')}) has no prompt.")
        width, height = int(sb.get("width", 960)), int(sb.get("height", 544))
        seconds = float(seg.get("seconds", 5))
        length = clip_length(shot, seconds, fps, context_length, geiru_drop)

        # reference images: wired first, then the segment's own list or the storyboard's
        images = [im for im in (image_1, image_2, image_3) if im is not None]
        names = seg.get("refs") if isinstance(seg.get("refs"), list) else sb.get("refs", [])
        images += [load_image(n) for n in names if n]

        # voice-timbre references: up to 3, each the voice of one subject
        ref_audios, lines = {}, []
        for k, (audio, subject) in enumerate(voices_for(sb, seg, voice)[:3]):
            ref_audios[f"ref_audio_{k}"] = audio
            if f"<Audio {k + 1}>" not in prompt:
                lines.append(f"<Audio {k + 1}> is the voice-timbre reference for <Subject {subject}> (S{subject}).")
        if lines:
            prompt = "\n".join(lines) + "\n" + prompt

        # audio lock: the slice of the master track (or of the segment's own file) this clip covers
        lock = None
        lmode = seg.get("lock", "off")
        if lmode in ("master", "file"):
            if lmode == "master":
                src = load_audio(sb["master_audio"]) if sb.get("master_audio") else lock_audio
                if src is None:
                    raise ValueError(f"H3 Director Desk: segment {shot} locks to the master audio, but none is set.")
                start = segment_start(segs, shot, fps) + float(sb.get("master_offset", 0) or 0)
            else:
                if not seg.get("lock_file"):
                    raise ValueError(f"H3 Director Desk: segment {shot} locks to its own audio file, but none is set.")
                src = load_audio(seg["lock_file"])
                start = float(seg.get("lock_start", 0) or 0)
            start -= held_frames(shot, context_length) / fps   # the held head plays the previous clip's audio
            lock = slice_audio(src, start, length / fps)

        from comfy_extras.nodes_minimax_h3 import MiniMaxH3ReferenceToVideo
        res = MiniMaxH3ReferenceToVideo.execute(
            clip=clip, prompt=prompt, width=width, height=height, length=length,
            ref_image_size=sb.get("ref_image_size", "match"), vae=vae, audio_vae=audio_vae,
            ref_images={f"ref_image_{i}": im for i, im in enumerate(images)} or None,
            ref_audios=ref_audios or None)
        positive, latent = res.result[0], res.result[1]
        seed = int(seg.get("seed", 0)) & 0xFFFFFFFFFFFFFFFF
        info = {"shot": shot, "name": seg.get("name", ""), "seconds": seconds, "length": length,
                "lock_audio": lock, "steps": int(seg.get("steps", 0) or 0)}
        return (positive, latent, seed, prompt, info, width, height, length)


class H3DirectorAudioLock:
    """Exact-audio lock that keeps H3 Motion Context's hold. MiniMax H3 Native Exact-Audio Lock replaces the whole
    noise mask, which un-holds the joined frames; this one replaces only the audio half of it."""

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"model": ("MODEL",), "latent": ("LATENT",), "segment": ("H3_SEGMENT",)},
                "optional": {"audio_vae": ("VAE",)}}

    RETURN_TYPES = ("MODEL", "LATENT")
    RETURN_NAMES = ("model", "latent")
    FUNCTION = "lock"
    CATEGORY = "MiniMax H3/Motion Context"
    DESCRIPTION = ("Put between H3 Motion Context and the sampler. Locks the segment's audio (lip sync) when the "
                   "Director Desk says so, keeping the Motion Context hold on the picture; otherwise passes through.")

    def lock(self, model, latent, segment, audio_vae=None):
        audio = (segment or {}).get("lock_audio")
        if audio is None:
            return (model, latent)
        if audio_vae is None:
            raise ValueError("H3 Director Audio Lock: wire the audio VAE to lock audio.")
        samples = latent.get("samples")
        if samples is None or not getattr(samples, "is_nested", False):
            raise ValueError("H3 Director Audio Lock needs a joint MiniMax H3 AV latent.")
        video, audio_tpl = samples.unbind()[:2]
        wav = audio["waveform"][:1]
        sr, vae_sr = int(audio["sample_rate"]), int(getattr(audio_vae, "audio_sample_rate", 32000))
        if sr != vae_sr:
            import torchaudio
            wav = torchaudio.functional.resample(wav, sr, vae_sr)
        exact = audio_vae.encode(wav.movedim(1, -1)).to(audio_tpl.device, audio_tpl.dtype)
        t = audio_tpl.shape[-1]
        exact = exact[..., :t] if exact.shape[-1] >= t else F.pad(exact, (0, t - exact.shape[-1]))
        vmask = torch.ones_like(video)
        old = latent.get("noise_mask")
        if old is not None and getattr(old, "is_nested", False):
            vmask = old.unbind()[0]
        out = dict(latent)
        out["samples"] = comfy.nested_tensor.NestedTensor((video, exact))
        out["noise_mask"] = comfy.nested_tensor.NestedTensor((vmask, torch.zeros_like(exact)))
        m = model.clone()
        opts = m.model_options["transformer_options"] = dict(m.model_options.get("transformer_options", {}))
        opts["minimax_h3_lock_audio_clean"] = True
        return (m, out)


# ---------------------------------------------------------------- routes

def _safe(base, rel):
    p = os.path.realpath(os.path.join(base, rel))
    return p if p.startswith(os.path.realpath(base) + os.sep) else None


def _dirs(chain, upscale_folder):
    out = folder_paths.get_output_directory()
    chain_dir = _safe(out, chain)
    up_dir = _safe(out, upscale_folder or os.path.join("h3_chain_upscale", chain))
    return out, chain_dir, up_dir


def _vid(out, path):
    return {"filename": os.path.basename(path), "subfolder": os.path.relpath(os.path.dirname(path), out).replace("\\", "/"),
            "mtime": os.path.getmtime(path)}


def _status(chain, upscale_folder):
    out, chain_dir, up_dir = _dirs(chain, upscale_folder)
    res = {"clips": [], "videos": {}, "versions": {}}
    if not chain_dir or not os.path.isdir(chain_dir):
        return res
    for f in glob.glob(os.path.join(chain_dir, "clip_*.safetensors")):
        stem = os.path.basename(f)[5:-12]
        if stem.isdigit():
            res["clips"].append({"index": int(stem), "mtime": os.path.getmtime(f)})
    res["clips"].sort(key=lambda c: c["index"])
    if up_dir and os.path.isdir(up_dir):
        for d in glob.glob(os.path.join(up_dir, "clip_*")):
            stem = os.path.basename(d)[5:]
            mp4s = sorted(glob.glob(os.path.join(d, "*.mp4")), key=os.path.getmtime)
            if stem.isdigit() and mp4s:
                res["videos"][int(stem)] = _vid(out, mp4s[-1])
        movies = sorted(glob.glob(os.path.join(up_dir, "*.mp4")), key=os.path.getmtime)
        if movies:
            res["videos"]["movie"] = _vid(out, movies[-1])
    for d in sorted(glob.glob(os.path.join(chain_dir, "_versions", "clip_*", "*"))):
        idx = int(os.path.basename(os.path.dirname(d))[5:])
        mp4s = glob.glob(os.path.join(d, "up", "*.mp4"))
        meta = {}
        if os.path.isfile(os.path.join(d, "meta.json")):
            meta = json.load(open(os.path.join(d, "meta.json"), encoding="utf-8"))
        res["versions"].setdefault(idx, []).append(
            {"id": os.path.basename(d), "seed": meta.get("seed"), "ph": meta.get("ph"), "made": meta.get("made"),
             "parent": meta.get("parent"),
             "video": _vid(out, mp4s[0]) if mp4s else None})
    return res


def _archive(chain, upscale_folder, index, seed=None, ph=None, made_at=None, parent=None):
    """Copy the current take of a segment (latent + upscaled clip) into the chain's _versions folder."""
    out, chain_dir, up_dir = _dirs(chain, upscale_folder)
    lat = os.path.join(chain_dir, f"clip_{index:05d}.safetensors")
    if not os.path.isfile(lat):
        return None
    vid = time.strftime("%m%d-%H%M%S")
    root = os.path.join(chain_dir, "_versions", f"clip_{index:05d}")
    k = 1
    while os.path.exists(os.path.join(root, vid if k == 1 else f"{vid}-{k}")):   # two swaps in one second
        k += 1
    vid = vid if k == 1 else f"{vid}-{k}"
    dst = os.path.join(root, vid)
    os.makedirs(dst)
    shutil.copy2(lat, dst)
    up = os.path.join(up_dir, f"clip_{index:05d}") if up_dir else None
    if up and os.path.isdir(up):
        shutil.copytree(up, os.path.join(dst, "up"), ignore=shutil.ignore_patterns("frames", "*.png"))
    json.dump({"seed": seed, "ph": ph, "made": made_at or os.path.getmtime(lat), "parent": parent, "time": time.time()},
              open(os.path.join(dst, "meta.json"), "w"))
    return vid


def _restore(chain, upscale_folder, index, version):
    out, chain_dir, up_dir = _dirs(chain, upscale_folder)
    src = _safe(os.path.join(chain_dir, "_versions", f"clip_{index:05d}"), version)
    if not src or not os.path.isdir(src):
        raise ValueError("no such version")
    shutil.copy2(os.path.join(src, f"clip_{index:05d}.safetensors"), os.path.join(chain_dir, f"clip_{index:05d}.safetensors"))
    if up_dir and os.path.isdir(os.path.join(src, "up")):
        dst = os.path.join(up_dir, f"clip_{index:05d}")
        shutil.rmtree(dst, ignore_errors=True)
        shutil.copytree(os.path.join(src, "up"), dst)
    shutil.rmtree(src)      # a swap: the picked take is the current one now, the old current one is archived
    return True


# ---------------------------------------------------------------- projects
# Every project lives in output/PM-GOAT/<name>/: chain/ (the latents), video/ (the upscaled clips and the movie)
# and storyboard.json (the panel's storyboard, so a project can be opened again in any workflow).
PROJECT_ROOT = "PM-GOAT"
_NAME_BAD = set('<>:"/\\|?*')


def _proj_root():
    root = os.path.join(folder_paths.get_output_directory(), PROJECT_ROOT)
    os.makedirs(root, exist_ok=True)
    return root


def _proj_dir(name):
    name = str(name or "").strip()
    if not name or name.startswith(".") or name.startswith("_") or any(c in _NAME_BAD for c in name) or len(name) > 80:
        raise ValueError("Project names use letters, numbers, - and _ (no / \\ : * ? \" < > |).")
    d = _safe(_proj_root(), name)
    if not d:
        raise ValueError("bad project name")
    return d


def _proj_list():
    out = []
    for d in sorted(glob.glob(os.path.join(_proj_root(), "*"))):
        n = os.path.basename(d)
        if not os.path.isdir(d) or n.startswith((".", "_")):
            continue
        clips = len(glob.glob(os.path.join(d, "chain", "clip_*.safetensors")))
        sbp = os.path.join(d, "storyboard.json")
        out.append({"name": n, "clips": clips,
                    "mtime": os.path.getmtime(sbp if os.path.isfile(sbp) else d)})
    out.sort(key=lambda x: -x["mtime"])
    return out


def _recycle(path):
    """Move a file or folder to the Windows Recycle Bin (recoverable). Elsewhere: into output/PM-GOAT/_deleted/."""
    if os.name == "nt":
        import ctypes
        from ctypes import wintypes

        class SHFILEOPSTRUCTW(ctypes.Structure):
            _fields_ = [("hwnd", wintypes.HWND), ("wFunc", wintypes.UINT), ("pFrom", wintypes.LPCWSTR),
                        ("pTo", wintypes.LPCWSTR), ("fFlags", ctypes.c_ushort), ("fAnyOperationsAborted", wintypes.BOOL),
                        ("hNameMappings", ctypes.c_void_p), ("lpszProgressTitle", wintypes.LPCWSTR)]
        FO_DELETE, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_SILENT, FOF_NOERRORUI = 3, 0x40, 0x10, 0x4, 0x400
        op = SHFILEOPSTRUCTW(None, FO_DELETE, os.path.abspath(path) + "\0\0", None,
                             FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOF_NOERRORUI, False, None, None)
        rc = ctypes.windll.shell32.SHFileOperationW(ctypes.byref(op))
        if rc != 0 or os.path.exists(path):
            raise OSError(f"could not move it to the Recycle Bin (code {rc})")
        return "Recycle Bin"
    dst = os.path.join(_proj_root(), "_deleted", os.path.basename(path) + time.strftime("-%Y%m%d-%H%M%S"))
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    shutil.move(path, dst)
    return dst


def _drop(chain, upscale_folder, index, version=None, promote=None):
    """Delete one take of a segment (to the Recycle Bin). version: an older take. No version: the current take;
    promote: the older take that becomes current in its place (none: the segment goes back to not made)."""
    out, chain_dir, up_dir = _dirs(chain, upscale_folder)
    vroot = os.path.join(chain_dir, "_versions", f"clip_{index:05d}")
    if version:
        src = _safe(vroot, version)
        if not src or not os.path.isdir(src):
            raise ValueError("no such take")
        _recycle(src)
        return True
    lat = os.path.join(chain_dir, f"clip_{index:05d}.safetensors")
    up = os.path.join(up_dir, f"clip_{index:05d}") if up_dir else None
    src = _safe(vroot, promote) if promote else None
    if promote and (not src or not os.path.isdir(src)):
        raise ValueError("no such take to promote")
    if os.path.isfile(lat):
        _recycle(lat)
    if up and os.path.isdir(up):
        _recycle(up)
    if src:
        shutil.copy2(os.path.join(src, f"clip_{index:05d}.safetensors"), lat)
        if up and os.path.isdir(os.path.join(src, "up")):
            shutil.copytree(os.path.join(src, "up"), up)
        shutil.rmtree(src)          # it is the current take now, not an older one
    return True


def register_routes():
    try:
        from aiohttp import web
        from server import PromptServer
    except Exception:
        return
    server = getattr(PromptServer, "instance", None)
    if server is None or getattr(register_routes, "_done", False):
        return
    register_routes._done = True

    def same_origin(request):
        origin = request.headers.get("Origin")
        return origin is None or origin.split("://", 1)[-1] == request.host

    @server.routes.get("/h3_director/status")
    async def status(request):
        chain = request.query.get("chain", "").strip().strip("/\\")
        if not chain:
            return web.json_response({"clips": [], "videos": {}, "versions": {}})
        return web.json_response(_status(chain, request.query.get("upscale_folder", "").strip()))

    @server.routes.get("/h3_director/audio_info")
    async def audio_info(request):
        try:
            a = load_audio(request.query.get("file", ""))
            return web.json_response({"seconds": a["waveform"].shape[-1] / int(a["sample_rate"])})
        except Exception as e:
            return web.json_response({"error": str(e)}, status=400)

    @server.routes.get("/h3_director/projects")
    async def projects(request):
        return web.json_response({"root": PROJECT_ROOT, "projects": _proj_list()})

    @server.routes.post("/h3_director/project")
    async def project(request):
        if not same_origin(request):
            return web.json_response({"error": "cross-origin"}, status=403)
        b = await request.json()
        act = b.get("action")
        try:
            d = _proj_dir(b.get("name"))
            if act == "create":
                if os.path.exists(d):
                    raise ValueError("A project with that name already exists: open it, or pick another name.")
                os.makedirs(os.path.join(d, "chain"))
                os.makedirs(os.path.join(d, "video"))
                return web.json_response({"ok": True})
            if act == "save":
                if not os.path.isdir(d):
                    raise ValueError("no such project")
                tmp = os.path.join(d, "storyboard.json.tmp")
                with open(tmp, "w", encoding="utf-8") as f:
                    f.write(str(b.get("storyboard") or "{}"))
                os.replace(tmp, os.path.join(d, "storyboard.json"))
                return web.json_response({"ok": True})
            if act == "open":
                sbp = os.path.join(d, "storyboard.json")
                if not os.path.isdir(d):
                    raise ValueError("no such project")
                txt = open(sbp, encoding="utf-8").read() if os.path.isfile(sbp) else ""
                return web.json_response({"storyboard": txt})
            if act == "delete":
                if not os.path.isdir(d):
                    raise ValueError("no such project")
                return web.json_response({"to": _recycle(d)})
        except Exception as e:
            return web.json_response({"error": str(e)}, status=400)
        return web.json_response({"error": "unknown action"}, status=400)

    @server.routes.post("/h3_director/version")
    async def version(request):
        if not same_origin(request):
            return web.json_response({"error": "cross-origin"}, status=403)
        b = await request.json()
        chain = str(b.get("chain", "")).strip().strip("/\\")
        uf = str(b.get("upscale_folder", "") or "")
        try:
            if b.get("action") == "archive":
                return web.json_response({"id": _archive(chain, uf, int(b["index"]), b.get("seed"), b.get("ph"), b.get("made"), b.get("parent"))})
            if b.get("action") == "drop":
                return web.json_response({"ok": _drop(chain, uf, int(b["index"]), b.get("version"), b.get("promote"))})
            if b.get("action") == "restore":
                _archive(chain, uf, int(b["index"]), b.get("seed"), b.get("ph"), b.get("made"), b.get("parent"))
                return web.json_response({"ok": _restore(chain, uf, int(b["index"]), str(b["version"]))})
        except Exception as e:
            return web.json_response({"error": str(e)}, status=400)
        return web.json_response({"error": "unknown action"}, status=400)


NODE_CLASS_MAPPINGS = {"H3DirectorDesk": H3DirectorDesk, "H3DirectorAudioLock": H3DirectorAudioLock}
NODE_DISPLAY_NAME_MAPPINGS = {"H3DirectorDesk": "🐐 PM GOAT Director", "H3DirectorAudioLock": "🐐 PM GOAT Director · Audio Lock"}
