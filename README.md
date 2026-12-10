# H3 Director Desk

A storyboard timeline for long one-take MiniMax H3 videos (30 s, 60 s and longer), built on
[H3 Motion Context](https://github.com/NikoDemon80/ComfyUI-H3-Motion-Context) by NikoDemon80.

Write the whole take as a list of segments, each with its own prompt, length, seed and refine steps.
Then make it **one segment at a time**: make segment 1, watch it in the panel, re-roll it until it is right,
approve it, and only then make segment 2 so that it continues from the approved segment. A bad segment costs
one re-roll of that segment only. Everything before it stays as approved.


## What it does

- **Timeline:** one tile per segment, drawn to scale. Green = approved, blue = made, amber = older than the
  segment before it (remake it), grey = not made yet. 🔒 = audio lock, 🎙 = own voice, 🖼 = own reference images.
- **⚙ Project:** resolution (Fast 960×544 → 1088p, Pro 1280×720 → 1440p, 9:16, 1:1 or custom), upscale scale,
  refine steps, reference images, up to 3 voice-timbre references (each set to a subject, S1-S3), master audio track for lip sync.
- **Segment editor:** name, seconds (1-15), seed, refine steps, prompt, and per segment: own reference images,
  voices (project / none / its own up to 3), audio lock (off / master track by the timeline / own file from a start time).
- **template:** fills in a prompt skeleton with this segment's beat times (held head, Geiru tail).
- **▶ Make / 🎲 Re-roll / ✓ Approve → next / ⏩ Make all remaining / ■ Stop.**
- **Takes:** remaking a segment keeps the old take (latent + clip). Click an older take to play it next to the
  current one, and **use** it to bring it back.
- **🎬 Build movie / Play movie**, **Import / Copy JSON**.

## Nodes

**H3 Director Desk** builds the current segment's Reference to Video conditioning and AV latent itself (so the
resolution, reference images and voice reference come from the storyboard), and outputs `positive`, `latent`,
`seed`, `prompt`, `segment`, `width`, `height`, `length`.

**H3 Director Audio Lock** goes between H3 Motion Context and the sampler. On a segment set to lock its audio it
puts the exact slice of the audio into the latent and keeps it clean, so H3 only draws the picture, lip-synced
to it. Unlike MiniMax H3 Native Exact-Audio Lock it replaces only the audio half of the noise mask, so Motion
Context's hold on the joined frames is kept. On other segments it passes everything through.

With **master audio**, each locked segment plays the part of the track under it on the timeline (segment start =
the sum of the earlier segments' lengths, plus the offset). From segment 2 on, the slice starts ~1.6 s earlier (context length frames),
under the held frames. Use **fit length** to set a segment's seconds to its audio.

## Wiring

Start from H3 Motion Context's example workflow, with Save Latent's `latent_path` wired into H3 Chain Upscale's
`latent_path` so that each segment is upscaled as soon as it is made. Remove MiniMax H3 Reference to Video. Then:

| H3 Director Desk | connects to |
|---|---|
| `clip`, `vae`, `audio_vae` inputs | the text encoder, video VAE and audio VAE loaders |
| `shot` input | H3 Motion Context **Load Latent** -> `shot` |
| `positive`, `latent` | H3 **Motion Context** -> `conditioning`, `latent`; `positive` also to **Save Latent** -> `conditioning` |
| `prompt` | Motion Context **Save Latent** -> `prompt` |
| `seed` | **RandomNoise** -> `noise_seed` |
| `segment` | **H3 Director Audio Lock** -> `segment` |

H3 Director Audio Lock takes the model and Motion Context's `latent` output, and feeds the guider's `model` and
the sampler's `latent_image`. Keep exactly one Load Latent and one Save Latent in the workflow.

## Writing segment prompts

- From segment 2 on, the first ~1.6 s (39 frames, the context length) are the held end of the previous segment.
  Write that beat as "keeps moving exactly as before", start the summary with "already in progress", and put the
  new action after it. The template button does this.
- The last ~0.7 s of every segment is remade by the next segment (Geiru drop). Keep it uneventful.
- Fit the length to the action: 4-5 beats for a 15 s segment, fewer for 10 s or 4 s. Do not pad.
- In a segment with no dialogue, keep any mention of a voice out of the sound description, or the character
  may mumble. Say "No music at all" for environment sound only.
- For each voice reference the desk adds `<Audio k> is the voice-timbre reference for <Subject n> (Sn).` unless
  the prompt already names `<Audio k>`. H3 takes at most 3.
- ⏩ Make all remaining makes every segment left in one go (audio-locked ones too) and approves each as it goes;
  ▶ Make makes one segment and waits for you.

## Requirements

- ComfyUI with MiniMax H3 support
- [ComfyUI-H3-Motion-Context](https://github.com/NikoDemon80/ComfyUI-H3-Motion-Context) 0.9.2 or later
- Comfyui-MMH3-UltimateUpscale (used by H3 Chain Upscale)

## License

MIT
