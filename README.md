# 🐐 PM GOAT Director

A storyboard desk for endless one-take MiniMax H3 videos (30 s, 60 s and longer), built on
[H3 Motion Context](https://github.com/NikoDemon80/ComfyUI-H3-Motion-Context) by NikoDemon80.
Made by [Prompt Mastery](https://www.youtube.com/@promptmastery).

- **Unlimited length**: chain as many segments as you like into one continuous shot.
- **Lip sync** to an uploaded track, segment by segment.
- **Image and voice references** for every segment.
- **Fix one segment** without touching the rest: every take is kept, and any take can be swapped back in.

Write the whole take as a list of segments, each with its own prompt, length and seed. Then make it
**one segment at a time**: make segment 1, watch it in the panel, re-roll it until it is right, approve it,
and only then make segment 2, which continues from the approved segment. A bad segment costs one re-roll of
that segment only. Everything before it stays as approved.

## The panel

**Project bar**
- 🆕 **New project**, open a project from the list, 🗑 **Delete project** (goes to the Recycle Bin).
- Each project lives in `output/PM-GOAT/<name>/`: `chain/` (latents and takes), `video/` (the clips and the
  movie) and `storyboard.json`. The desk points every save, load and upscale node at that folder for you.

**⚙ Project settings (all segments)**
- Resolution: Fast 960×544 (→ 1920×1088 after upscale), Pro 1280×720, 9:16, 1:1 or custom.
- Detail: Normal / More / Most = 1, 2 or 3 refine passes in the upscale.
- Image refs: Normal or Full size.

**Timeline**
- One tile per segment, drawn to true scale. Green = approved, blue = made, amber = older than the segment
  before it (remake it), grey = not made yet. **+** adds a segment.
- **🎵 Audio track** (optional): Upload audio… shows its waveform under the video timeline, with a ruler in
  seconds. ▶ Play plays it with a yellow playhead, ▶ This segment plays only the part under the selected
  segment, and clicking the waveform jumps there.
- **✂ Split into segments to fit audio** cuts the timeline into segments of up to 15 s that together cover the
  whole track (e.g. 33 s → 15 + 15 + 3.5), all lip-synced.

**Segment card** (the selected segment)
- Length in seconds (1-15), ◀ Move / Move ▶ / 🗑 Delete.
- 🖼 **Images**: + Add uploads to the image library (or drag an image onto the panel). Tick the images this
  segment uses; 🔗 shares an image with every segment.
- 🎙 **Voices**: up to 3 voice-timbre references, each set to a subject (S1-S3). 🔗 shares one with every
  segment.
- 👄 **Lip sync**: tick to make this segment follow the audio track under it.
- ✍ **Prompt**: type `@` to insert `<Picture k>` / `<Audio k>` with thumbnails. From segment 2 on,
  **+ Continue line** puts the line that joins it to the segment before at the top. The grey timing line above the
  box shows which seconds continue the previous segment, which are new, and which are trimmed at the join.
- **Takes**: every make of this segment, oldest first. ⭐ **Use this take** swaps it in, ⇆ **Side by side with
  current** compares two takes, ⛶ **Full screen**, 🗑 deletes a take (to the Recycle Bin). A take with the same
  seed and prompt as another is flagged.
- **More options**: detail for this segment only, seed (🎲 = new random seed), note.

**Buttons**
- **▶ Make** makes the selected segment and waits for you. **🎲 Re-roll** remakes it with a new seed (the old
  take is kept). **✓ Approve → next** approves it and moves on.
- **⏩ Make all remaining** makes every segment left in one go and approves each as it goes. **■ Stop**.
- **🎬 Build movie** joins all approved segments into one file. **Play movie** plays it in the panel.
- **🎞 Preview & pick** opens a full-screen window. Left: every take of every segment; click one to put it into the
  film. Right: the whole film joined, with seam markers. ◀ Seam / Seam ▶ jump between joins, 🔍 Freeze seam
  steps through one join frame by frame, and a red seam marks a segment made from a different take of the one
  before it. 🎬 **Export movie** writes the final file.
- **Import JSON / Copy JSON** move a whole storyboard in or out.

## Nodes

**🐐 PM GOAT Director** builds the current segment's Reference to Video conditioning and AV latent itself (so the
resolution, reference images and voice references come from the storyboard), and outputs `positive`,
`latent`, `seed`, `prompt`, `segment`, `width`, `height`, `length`.

**🐐 PM GOAT Director · Audio Lock** goes between H3 Motion Context and the sampler. On a lip-synced segment it puts the
exact slice of the audio track into the latent and keeps it clean, so H3 only draws the picture, lip-synced to
it. It replaces only the audio half of the noise mask, so Motion Context's hold on the joined frames is kept.
On other segments it passes everything through.

Each lip-synced segment plays the part of the track under it on the timeline. From segment 2 on, the slice
starts ~1.6 s earlier (the context length), under the held frames.

## Writing segment prompts

- From segment 2 on, the first ~1.6 s (39 frames, the context length) are the held end of the previous segment.
  Start with **+ Continue line**, describe that first beat as the same motion carrying on, and put the new
  action after it.
- The last ~0.7 s of every segment is remade by the next segment. Keep it uneventful.
- Fit the length to the action: 4-5 beats for a 15 s segment, fewer for 10 s or 4 s. Do not pad.
- In a segment with no dialogue, keep any mention of a voice out of the sound description, or the character
  may mumble. Say "No music at all" for environment sound only.
- For each voice reference the desk adds `<Audio k> is the voice-timbre reference for <Subject n> (Sn).` unless
  the prompt already names `<Audio k>`. H3 takes at most 3.

## Requirements

- ComfyUI with MiniMax H3 support
- [ComfyUI-H3-Motion-Context](https://github.com/NikoDemon80/ComfyUI-H3-Motion-Context) 0.9.3 or later by
  NikoDemon80. It provides the chain nodes and **H3 Chain Upscale**, the upscale node at the end of the example
  workflow. The upscale node is part of Motion Context, not of this pack.
- [Comfyui-MMH3-UltimateUpscale](https://github.com/bbaudio-2025/Comfyui-MMH3-UltimateUpscale) (used by H3 Chain Upscale)
- [ComfyUI-KJNodes](https://github.com/kijai/ComfyUI-KJNodes) (the SageAttention patch in the example workflow)

## Example workflow

`example_workflows/PM_GOAT_Director.json`: the desk wired to H3 Motion Context, Audio Lock and H3 Chain Upscale,
on a hybrid of the official FL2VA and Ref2VA models with the Pika Flex and DMD 8-step LoRAs. Open it, fill in the desk and
run one segment at a time.

| File | Folder | Download |
|---|---|---|
| `minimax_h3_hybrid_fl2va_ref2va_b25-49-int8.safetensors` | `diffusion_models` | [smhfacct/Minimax-H3-fl2va-ref2va-hybrid-models](https://huggingface.co/smhfacct/Minimax-H3-fl2va-ref2va-hybrid-models) |
| `qwen3vl_32b_minimax_h3_int8_convrot.safetensors` | `text_encoders` | [Comfy-Org/MiniMax-H3](https://huggingface.co/Comfy-Org/MiniMax-H3) |
| `minimax_h3_video_vae_int8_convrot.safetensors` | `vae` | [Comfy-Org/MiniMax-H3](https://huggingface.co/Comfy-Org/MiniMax-H3) |
| `minimax_h3_audio_vae_fp32.safetensors` | `vae` | [Comfy-Org/MiniMax-H3](https://huggingface.co/Comfy-Org/MiniMax-H3) |
| `pika_h3_flex_ref2va_v1_bf16.safetensors` | `loras` | [Comfy-Org/MiniMax-H3](https://huggingface.co/Comfy-Org/MiniMax-H3) |
| `minimax_h3_dmd_ref2va_8step_turbo_pruned.safetensors` | `loras` | [Hugging Face](https://huggingface.co/RunningHubAI/rh-minimax-h3-dmd-ref2va-8step-turbo-pruned.safetensors-lora) |
| `minimax_h3_latent_upscaler_3d_conv_v1_bf16.safetensors` | `latent_upscale_models` | [LBH-123-AI/Minimax_h3_latent_Upscaler](https://huggingface.co/LBH-123-AI/Minimax_h3_latent_Upscaler) |

## License

MIT
