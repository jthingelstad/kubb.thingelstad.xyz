-- The scenes' colours (1.13.7; Jamie, 2026-12-04, agreeing to fold the scene colours into
-- the engine with the pieces): what each scene paints, so every client draws a scene the
-- same and none keeps its own copy. The values are the web's (src/render/palette.js and
-- each scene's module, the reference client), taken as the web drew them on 2026-12-04.
-- Pure data, no playdate.*; nothing in the physics reads it. The 3D pieces' own paint is
-- core/wood.lua (wood.paint); these are the ground, the sky and the flat renderers' tones.
--
--   palette.scenes[id]   a scene's colours, for each id in core/scenes' catalogue
--   palette.of(id)       its colours; an id the catalogue does not have is Park's
--
-- Every colour is an integer 0xrrggbb. A key ending in Alpha is that colour's opacity
-- (0 to 1, only where it is not opaque); the few other numbers and flags are named below.
-- An entry:
--   ground  pitch (the playing area), rough (outside the sidelines and past the
--           baselines), speck (the rough's marks), sky, haze (the far ground's fade),
--           line (the field lines); a scene's own: stripe (Tournament's mown bands), edge
--           and rim (Camping's clearing going dark), glow (light on the lines at night),
--           floor, grid, sheen (Techno's floor, its grid and its shine), gridEvery (m
--           between grid lines), gridAlpha, reflect (how much the floor reflects, 0 to 1);
--           noSpeck (draw no specks), mono (one bit: Black & White)
--   wood    the flat renderers' tones of bare wood: top (the lit top), light (the lit
--           sides), shade (the sides away from the light), end and endShade (end grain),
--           grain and grainShade (its strokes), ring (end-grain rings), bevel (the bevel's
--           highlight); halo (a glowing piece's light)
--   stake   the stakes' tones, the same keys
--   ink     outlines and hard shadows
--   kingMark  the king's carved marks
--   batonShade  (Black & White) a baton's shaded side
--
-- A client reads them with kubbCall("wood.palette", { scene }) (docs/SESSION.md "Wood").

-- 1.13.8 (Jamie, 2026-12-05: brighten the faint lines on every client): Beach's lines a
-- rope brown on its sand (4.4:1, white was 1.4:1), and Tournament's grass and stripes
-- 8% deeper so its white lines read at 3.1:1 on the stripes (were 2.6:1). Every line
-- is at least 3:1 on the pitch under it (test_wood).

local palette = {}

palette.scenes = {
	day = {
		ground = { haze = 0xc4dfc0, line = 0xffffff, pitch = 0x5fa43c, rough = 0x3f7a2a, sky = 0xd8ecf2, speck = 0x2f6120 },
		ink = 0x16130f,
		kingMark = 0x2a2118,
		stake = { ["end"] = 0xb38550, endShade = 0x8a6234, light = 0xc9a06a, shade = 0x8a6234, top = 0xb38550 },
		wood = { bevel = 0xfff3d8, ["end"] = 0xe2bf86, endShade = 0xa87a42, grain = 0xc79d63, grainShade = 0x8d6535, light = 0xecd2a0, ring = 0xc0935a, shade = 0xb88a4f, top = 0xf6e4bf },
	},
	beach = {
		ground = { haze = 0xe9dcb6, line = 0x7a5a2e, pitch = 0xecd59f, rough = 0xe0c184, sky = 0xd4eef7, speck = 0xbf9b5c },
		ink = 0x16130f,
		kingMark = 0x2a2118,
		stake = { ["end"] = 0xb38550, endShade = 0x8a6234, light = 0xc9a06a, shade = 0x8a6234, top = 0xb38550 },
		wood = { bevel = 0xfff3d8, ["end"] = 0xe2bf86, endShade = 0xa87a42, grain = 0xc79d63, grainShade = 0x8d6535, light = 0xecd2a0, ring = 0xc0935a, shade = 0xb88a4f, top = 0xf6e4bf },
	},
	night = {
		ground = { edge = 0x0b1813, glow = 0x6fcfff, line = 0xe6f8ff, pitch = 0x284a3b, rim = 0x04090a, rough = 0x1a3329, sky = 0x02040b, speck = 0x10241b },
		ink = 0x060a13,
		kingMark = 0x6e4512,
		stake = { ["end"] = 0xdcf5ff, endShade = 0x86bddf, halo = 0x7fd4ff, light = 0xc4ecff, shade = 0x86bddf, top = 0xeafaff },
		wood = { bevel = 0xffffff, ["end"] = 0xddfcf4, endShade = 0x6fbfae, grain = 0xa9ebdc, grainShade = 0x66b5a5, halo = 0x5ff0d2, light = 0xc8f8ec, ring = 0xa4e7d8, shade = 0x82d3c2, top = 0xf4fffc },
	},
	tournament = {
		ground = { haze = 0xcfe4c4, line = 0xffffff, pitch = 0x579637, rough = 0x4f9234, sky = 0xe2f2f7, speck = 0x356e23, stripe = 0x62a240 },
		ink = 0x16130f,
		kingMark = 0x2a2118,
		stake = { ["end"] = 0xb38550, endShade = 0x8a6234, light = 0xc9a06a, shade = 0x8a6234, top = 0xb38550 },
		wood = { bevel = 0xfff3d8, ["end"] = 0xe2bf86, endShade = 0xa87a42, grain = 0xc79d63, grainShade = 0x8d6535, light = 0xecd2a0, ring = 0xc0935a, shade = 0xb88a4f, top = 0xf6e4bf },
	},
	court = {
		ground = { haze = 0xe0dfcc, line = 0xfff8dc, noSpeck = true, pitch = 0x25827f, rough = 0xa4bcb3, sky = 0xeceddb },
		ink = 0x16130f,
		kingMark = 0x2a2118,
		stake = { ["end"] = 0xffdda1, endShade = 0xb78144, light = 0xf3c163, shade = 0xb78144, top = 0xfcf4db },
		wood = { bevel = 0xfff3d8, ["end"] = 0xe2bf86, endShade = 0xa87a42, grain = 0xc79d63, grainShade = 0x8d6535, light = 0xecd2a0, ring = 0xc0935a, shade = 0xb88a4f, top = 0xf6e4bf },
	},
	snow = {
		ground = { haze = 0xeef2f6, line = 0x3f78bd, pitch = 0xeef3f8, rough = 0xdfe8f1, sky = 0xe8eef4, speck = 0xb4c6da },
		ink = 0x16130f,
		kingMark = 0x2a2118,
		stake = { ["end"] = 0xb38550, endShade = 0x8a6234, light = 0xc9a06a, shade = 0x8a6234, top = 0xb38550 },
		wood = { bevel = 0xfff3d8, ["end"] = 0xe2bf86, endShade = 0xa87a42, grain = 0xc79d63, grainShade = 0x8d6535, light = 0xecd2a0, ring = 0xc0935a, shade = 0xb88a4f, top = 0xf6e4bf },
	},
	bw = {
		batonShade = 0x000000,
		ground = { haze = 0xffffff, line = 0x000000, mono = true, noSpeck = true, pitch = 0xffffff, rough = 0xffffff, sky = 0xffffff, speck = 0x000000 },
		ink = 0x000000,
		kingMark = 0x000000,
		stake = { ["end"] = 0xffffff, endShade = 0x000000, light = 0xffffff, shade = 0x000000, top = 0xffffff },
		wood = { bevel = 0xffffff, ["end"] = 0xffffff, endShade = 0x000000, grain = 0x000000, grainShade = 0x000000, light = 0xffffff, ring = 0x000000, shade = 0x000000, top = 0xffffff },
	},
	neon = {
		ground = { floor = 0x02060c, glow = 0x2be4ff, grid = 0x1fd7ee, gridAlpha = 0.55, gridEvery = 1, haze = 0x000000, line = 0xd8feff, pitch = 0x0a3c50, pitchAlpha = 0.34, reflect = 0.26, rough = 0x000000, sheen = 0x0d3a4c, sky = 0x000000 },
		ink = 0xe9fbff,
		kingMark = 0xff5c9d,
		stake = { bevel = 0x5d6b80, ["end"] = 0x0e1522, endShade = 0x05080e, grain = 0x0b111c, grainShade = 0x060a12, light = 0x0b111c, ring = 0x0e1522, shade = 0x060a12, top = 0x111827 },
		wood = { bevel = 0x5d6b80, ["end"] = 0x0e1522, endShade = 0x05080e, grain = 0x0b111c, grainShade = 0x060a12, light = 0x0b111c, ring = 0x0e1522, shade = 0x060a12, top = 0x111827 },
	},
	mars = {
		ground = { haze = 0xda9472, line = 0xffddaa, pitch = 0xbe7151, rough = 0xaf6349, sky = 0xe9b78f, speck = 0x91533f },
		ink = 0x16130f,
		kingMark = 0x2a2118,
		stake = { ["end"] = 0xb38550, endShade = 0x8a6234, light = 0xc9a06a, shade = 0x8a6234, top = 0xb38550 },
		wood = { bevel = 0xfff3d8, ["end"] = 0xe2bf86, endShade = 0xa87a42, grain = 0xc79d63, grainShade = 0x8d6535, light = 0xecd2a0, ring = 0xc0935a, shade = 0xb88a4f, top = 0xf6e4bf },
	},
}

function palette.of(id)
	return palette.scenes[id] or palette.scenes.day
end

tw.palette = palette
