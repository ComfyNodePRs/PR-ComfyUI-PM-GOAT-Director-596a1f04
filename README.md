# H3 Director Desk

A storyboard timeline for long one-take MiniMax H3 videos (30 s, 60 s and longer), built on
[H3 Motion Context](https://github.com/NikoDemon80/ComfyUI-H3-Motion-Context) by NikoDemon80.

Write the whole take as a list of segments, each with its own prompt, length, seed and refine steps.
Then make it **one segment at a time**: make segment 1, watch it in the panel, re-roll it until it is right,
approve it, and only then make segment 2 so that it continues from the approved segment. A bad segment costs
one re-roll of that segment only. Everything before it stays as approved.

![panel](assets/panel.png)

## What it does

- **Timeline:** one tile per segment, drawn to scale. Green = approved, blue = made, amber = older than the
  segment before it (remake it), grey = not made yet.
- **Segment editor:** name, seconds (1-15), seed, refine steps, prompt.
- **▶ Make / 🎲 Re-roll / ✓ Approve → next:** sets Motion Context's Load/Save `clip_index` for that segment,
  copies `context_length` and `geiru_drop` from the Motion Context node, sets Chain Upscale's `upscale_steps`
  when the segment has its own, and queues the workflow.
- **Preview:** plays the segment's upscaled clip, or the joined movie.
- **Import / Copy JSON:** move a storyboard between workflows, or write it with a script or an LLM.

The node outputs the current segment's `prompt`, `length` (frames, worked out from the seconds: H3's 17n+5
frames, plus the held context from segment 2 on, plus 17 Geiru-drop frames) and `seed`.

## Wiring

Start from H3 Motion Context's example workflow, with Save Latent's `latent_path` wired into H3 Chain Upscale's
`latent_path` so that each segment is upscaled as soon as it is made. Then:

| H3 Director Desk | goes to |
|---|---|
| `shot` input | H3 Motion Context **Load Latent** -> `shot` |
| `prompt` | MiniMax H3 **Reference to Video** -> `prompt`, and Motion Context **Save Latent** -> `prompt` |
| `length` | MiniMax H3 **Reference to Video** -> `length` |
| `seed` | **RandomNoise** -> `noise_seed` |

Keep exactly one Load Latent and one Save Latent in the workflow. When every segment is approved, join the
movie with the **Create movie** button on the Chain Upscale panel.

## Writing segment prompts

- From segment 2 on, the first ~1.6 s (39 frames at 24 fps) are the held end of the previous segment. Write that
  beat as "keeps moving exactly as before", start the summary with "already in progress", and put the new action
  after it.
- The last ~0.7 s of every segment is remade by the next segment (Geiru drop). Keep it uneventful.
- Fit the length to the action: 4-5 beats for a 15 s segment, fewer for 10 s or 4 s. Do not pad.
- In a segment with no dialogue, keep any mention of a voice out of the sound description, or the character
  may mumble.

## Requirements

- ComfyUI with MiniMax H3 support
- [ComfyUI-H3-Motion-Context](https://github.com/NikoDemon80/ComfyUI-H3-Motion-Context) 0.9.2 or later
- [Comfyui-MMH3-UltimateUpscale](https://github.com/) (used by H3 Chain Upscale)

## License

MIT
