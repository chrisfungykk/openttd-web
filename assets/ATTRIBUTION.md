# Asset attribution

Every external asset used by this project is logged here: source URL, author, license, and where it is used. No entry, no ship.

None of these are committed — they are fetched by `node tools/fetch-assets.mjs`
and gitignored, because together they are ~25 MB. A clone that has not run the
fetcher boots and plays; it simply has no sprites, no sound and no music.

| Date | Asset | Author | License | Source | Used for |
|---|---|---|---|---|---|
| 2026-07 | OpenGFX 8.0 (`ogfx1_base.grf`, `ogfxe_extra.grf`, and the arctic/tropical/toyland climate GRFs) | The OpenGFX developers | GPL v2 | https://cdn.openttd.org/opengfx-releases/8.0/opengfx-8.0-all.zip | Retro sprite tier: all base graphics, plus the per-climate overlays (`gfxinit.cpp:186-197`) without which every climate draws temperate art |
| 2026-08-03 | OpenSFX 1.0.3 (`opensfx.cat`, `opensfx.obs`) | The OpenSFX developers | CC BY-SA 3.0, GPL v2 (or later), and CDDL 1.1 — see the bundled `license.txt` / `readme.txt` for which applies to which sample | https://cdn.openttd.org/opensfx-releases/1.0.3/opensfx-1.0.3-all.zip | Sound effects: the 73-entry sample catalogue `AudioBus` plays through `SoundPlayer` (Q5) |
| 2026-08-03 | OpenMSX 0.4.2 (31 `.mid` tracks + `openmsx.obm`) | The OpenMSX developers | GPL v2 | https://cdn.openttd.org/openmsx-releases/0.4.2/openmsx-0.4.2-all.zip | Jukebox: the music catalogue `OpenMsxMusicSource` feeds to `MusicPlayer` (Q5). Standard MIDI — playing it audibly needs a synthesiser and instrument bank, which is not bundled |

## Not bundled, and why

**A General MIDI soundfont.** The OpenMSX tracks are notation, not audio, so
hearing them needs a synth with an instrument bank. The freely-licensed banks
that would do it (GeneralUser GS, FluidR3) run 30-140 MB — an order of
magnitude more than every other asset here combined, for one feature. The
`MusicSource` seam delivers track bytes, so a synth can be dropped in behind it
without touching the jukebox, the playlist model or the window.
