"""H3 Director Desk.

One node holds the whole storyboard of a long take: a list of segments, each with its own prompt, length in
seconds, seed and refine steps. Wire H3 Motion Context Load Latent's `shot` output into it, and it hands the
segment being made to the rest of the graph: prompt -> Reference to Video, length -> Reference to Video,
seed -> RandomNoise. Its panel (web/h3_director.js) edits the storyboard, shows it as a timeline, and makes,
re-rolls and approves one segment at a time by driving the Load/Save clip_index widgets of H3 Motion Context.
"""
import glob
import json
import os

import folder_paths


def base_frames(seconds, fps):
    """H3 clips are 17n+5 frames long. Pick the closest one to the asked duration."""
    n = max(1, round((float(seconds) * fps - 5) / 17))
    return 17 * n + 5


def clip_length(shot, seconds, fps, context_length, geiru_drop):
    """Frames to ask Reference to Video for. From the second clip on, the held context sits inside the clip,
    so it is added on top of the new frames; with Geiru drop every clip makes 17 more frames that the next
    clip remakes."""
    length = base_frames(seconds, fps)
    if shot > 1:
        length += int(context_length) - 5
    if geiru_drop:
        length += 17
    return length


def parse(storyboard):
    try:
        data = json.loads(storyboard or "{}")
    except json.JSONDecodeError as e:
        raise ValueError(f"H3 Director Desk: the storyboard is not valid JSON ({e})")
    if isinstance(data, list):
        data = {"segments": data}
    return data


class H3DirectorDesk:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "shot": ("INT", {"forceInput": True, "tooltip": "The segment being made, counting from 1. Wire "
                                 "H3 Motion Context Load Latent's `shot` output here."}),
                "storyboard": ("STRING", {"multiline": True, "default": json.dumps({"segments": []}),
                                          "tooltip": "Edited in the panel. JSON: {\"segments\": [{\"name\", "
                                          "\"seconds\", \"seed\", \"steps\", \"prompt\"}]}"}),
                "context_length": ("INT", {"default": 39, "min": 1, "max": 200, "tooltip": "Must match H3 Motion "
                                           "Context's context_length (the panel copies it before every run)."}),
                "geiru_drop": ("BOOLEAN", {"default": True, "tooltip": "Must match H3 Motion Context's geiru_drop "
                                           "(the panel copies it before every run)."}),
                "fps": ("INT", {"default": 24, "min": 1, "max": 60}),
            },
        }

    RETURN_TYPES = ("STRING", "INT", "INT", "FLOAT", "INT", "INT")
    RETURN_NAMES = ("prompt", "length", "seed", "seconds", "shot", "segments")
    FUNCTION = "pick"
    CATEGORY = "MiniMax H3/Motion Context"
    DESCRIPTION = ("Storyboard for a chained H3 long take. Outputs the prompt, frame length and seed of the segment "
                   "being made. Use the panel buttons to make, re-roll and approve one segment at a time.")

    def pick(self, shot, storyboard, context_length, geiru_drop, fps):
        segs = parse(storyboard).get("segments", [])
        shot = max(1, int(shot))
        if shot > len(segs):
            raise ValueError(f"H3 Director Desk: segment {shot} is not in the storyboard yet "
                             f"({len(segs)} segments). Add it in the panel first.")
        seg = segs[shot - 1]
        prompt = (seg.get("prompt") or "").strip()
        if not prompt:
            raise ValueError(f"H3 Director Desk: segment {shot} ({seg.get('name', '')}) has no prompt.")
        seconds = float(seg.get("seconds", 5))
        length = clip_length(shot, seconds, fps, context_length, geiru_drop)
        seed = int(seg.get("seed", 0)) & 0xFFFFFFFFFFFFFFFF
        return (prompt, length, seed, seconds, shot, len(segs))


def _status(chain, upscale_folder):
    """Which segments of a chain exist on disk: the saved latent of each clip, and its upscaled video if any."""
    out_dir = os.path.realpath(folder_paths.get_output_directory())
    chain_dir = os.path.realpath(os.path.join(out_dir, chain))
    if not chain_dir.startswith(out_dir + os.sep) or not os.path.isdir(chain_dir):
        return {"clips": [], "videos": {}}
    clips = []
    for f in glob.glob(os.path.join(chain_dir, "clip_*.safetensors")):
        stem = os.path.basename(f)[5:-12]
        if stem.isdigit():
            clips.append({"index": int(stem), "mtime": os.path.getmtime(f)})
    up = upscale_folder or os.path.join("h3_chain_upscale", chain)
    up_dir = os.path.realpath(os.path.join(out_dir, up))
    videos = {}
    if up_dir.startswith(out_dir + os.sep) and os.path.isdir(up_dir):
        for d in glob.glob(os.path.join(up_dir, "clip_*")):
            stem = os.path.basename(d)[5:]
            mp4s = sorted(glob.glob(os.path.join(d, "*.mp4")), key=os.path.getmtime)
            if stem.isdigit() and mp4s:
                rel = os.path.relpath(os.path.dirname(mp4s[-1]), out_dir).replace("\\", "/")
                videos[int(stem)] = {"filename": os.path.basename(mp4s[-1]), "subfolder": rel,
                                     "mtime": os.path.getmtime(mp4s[-1])}
        movies = sorted(glob.glob(os.path.join(up_dir, "*.mp4")), key=os.path.getmtime)
        if movies:
            videos["movie"] = {"filename": os.path.basename(movies[-1]),
                               "subfolder": os.path.relpath(up_dir, out_dir).replace("\\", "/"),
                               "mtime": os.path.getmtime(movies[-1])}
    return {"clips": sorted(clips, key=lambda c: c["index"]), "videos": videos}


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

    @server.routes.get("/h3_director/status")
    async def status(request):
        chain = request.query.get("chain", "").strip().strip("/\\")
        if not chain:
            return web.json_response({"clips": [], "videos": {}})
        return web.json_response(_status(chain, request.query.get("upscale_folder", "").strip()))


NODE_CLASS_MAPPINGS = {"H3DirectorDesk": H3DirectorDesk}
NODE_DISPLAY_NAME_MAPPINGS = {"H3DirectorDesk": "H3 Director Desk"}
