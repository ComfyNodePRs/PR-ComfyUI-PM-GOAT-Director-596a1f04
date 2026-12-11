# H3 Director Desk

A storyboard timeline for long one-take MiniMax H3 videos (30 s, 60 s and longer), built on
[H3 Motion Context](https://github.com/NikoDemon80/ComfyUI-H3-Motion-Context) by NikoDemon80.

Write the whole take as a list of segments, each with its own prompt, length and seed. Then make it
**one segment at a time**: make segment 1, watch it in the panel, re-roll it until it is right, approve it,
and only then make segment 2, which continues from the approved segment. A bad segment costs one re-roll of
that segment only. Everything before it stays as approved.

## The panel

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
- ✍ **Prompt**: type `@` to insert `<Picture k>` / `<Audio k>` with thumbnails. **Insert starter prompt**
  fills in a skeleton with this segment's beat times already worked out.
- **More options**: detail for this segment only, seed (🎲 = new random seed), note.

**Buttons**
- **▶ Make** makes the selected segment and waits for you. **🎲 Re-roll** remakes it with a new seed (the old
  take is kept). **✓ Approve → next** approves it and moves on.
- **⏩ Make all remaining** makes every segment left in one go and approves each as it goes. **■ Stop**.
- **🎬 Build movie** joins all approved segments into one file. **Play movie** plays it in the panel.
- **Import JSON / Copy JSON** move a whole storyboard in or out.

## Nodes

**H3 Director Desk** builds the current segment's Reference to Video conditioning and AV latent itself (so the
resolution, reference images and voice references come from the storyboard), and outputs `positive`,
`latent`, `seed`, `prompt`, `segment`, `width`, `height`, `length`.

**H3 Director Audio Lock** goes between H3 Motion Context and the sampler. On a lip-synced segment it puts the
exact slice of the audio track into the latent and keeps it clean, so H3 only draws the picture, lip-synced to
it. It replaces only the audio half of the noise mask, so Motion Context's hold on the joined frames is kept.
On other segments it passes everything through.

Each lip-synced segment plays the part of the track under it on the timeline. From segment 2 on, the slice
starts ~1.6 s earlier (the context length), under the held frames.

## Writing segment prompts

- From segment 2 on, the first ~1.6 s (39 frames, the context length) are the held end of the previous segment.
  Write that beat as "keeps moving exactly as before", start the summary with "already in progress", and put
  the new action after it. Insert starter prompt does this for you.
- The last ~0.7 s of every segment is remade by the next segment. Keep it uneventful.
- Fit the length to the action: 4-5 beats for a 15 s segment, fewer for 10 s or 4 s. Do not pad.
- In a segment with no dialogue, keep any mention of a voice out of the sound description, or the character
  may mumble. Say "No music at all" for environment sound only.
- For each voice reference the desk adds `<Audio k> is the voice-timbre reference for <Subject n> (Sn).` unless
  the prompt already names `<Audio k>`. H3 takes at most 3.

## Requirements

- ComfyUI with MiniMax H3 support
- [ComfyUI-H3-Motion-Context](https://github.com/NikoDemon80/ComfyUI-H3-Motion-Context) 0.9.2 or later
- [Comfyui-MMH3-UltimateUpscale](https://github.com/bbaudio-2025/Comfyui-MMH3-UltimateUpscale) (used by H3 Chain Upscale)

## License

MIT
