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

-- 1.13.13 (Jamie, 2026-12-08: how it looks becomes served data): the rest of what the web
-- paints each scene with, its own until now (src/render/palette.js, woods.js, arena.js and
-- world.js), at the values it drew on 2026-12-08. A client that draws less reads less.
--   sky       the sky's gradient: top, low, and Camping's mid (ground.sky is the colour
--             the ground fades to; the two differ in Park)
--   cone      the Kid line's cones: cone, band, ink. Kid mode went in 2.1.1; the paint stays
--             through 2.1.x so a look served by a 2.1.1 site and a 2.1.0 app agree
--   kingWood  (Camping) the king's glowing tones, wood's keys and his halo
--   baton     (Camping) a baton by moonlight: light, shade and shadeAlpha, end, ring, rim;
--             (Techno) a baton's light: edge, body, core
--   team      (Techno) each team's lit edges: lit, dim (a piece that lies), deep, dimDeep
--   kingDim   (Techno) the king's light while he lies (lit is kingMark)
--   scenery   what stands round the pitch and the scene's effects, by the web's names: a
--             key with a sibling <key>Alpha is that colour's opacity; a list is colours
--             a renderer takes in turn (the stars, the umbrellas' panels, the dust)
local S = palette.scenes
S.day.sky = { top = 0x5ea9e0, low = 0xd6ecf4 }
S.day.cone = { cone = 0xff7a1f, band = 0xffffff, ink = 0x16130f }
S.day.scenery = {
	cloud = { face = 0xffffff, shade = 0xdbe9f2 },
	oak = { leaf = 0x3f7f35, lit = 0x559a43, trunk = 0x6b4a33, ink = 0x16130f },
	oakFar = { leaf = 0x4a8642, lit = 0x5c9a52, trunk = 0x6b4a33, ink = 0x16130f },
	pine = { leaf = 0x2f6447, trunk = 0x5a4030, ink = 0x16130f },
	path = 0xc9b98f, pathEdge = 0xb3a37a,
	bench = { wood = 0xb5793f, iron = 0x2d2a26 },
	blanket = { 0xd9473b, 0xf6efe0 },
	cooler = { body = 0x2f7fc4, lid = 0xf6efe0 },
	crate = { wood = 0xd9b37a, kubb = 0xefd8a8 },
	bin = { body = 0x2f6b3e, lid = 0x24522f },
	lamp = { pole = 0x2d2a26, glass = 0xf6efc8 },
	kite = { a = 0xe8463a, b = 0xf2c418, tail = 0xe8463a, line = 0x16130f, lineAlpha = 0.45 },
	bird = 0x2d2a26,
	shadow = 0x16130f, shadowAlpha = 0.22,
}
S.beach.sky = { top = 0x5fb8e3, low = 0xd4eef7 }
S.beach.cone = { cone = 0xff6a2b, band = 0xffffff, ink = 0x16130f }
S.beach.scenery = {
	sun = { face = 0xfff3c2, halo = 0xffecaa, haloAlpha = 0.45 },
	sea = { near = 0x2aa3c7, far = 0x1c7fae, haze = 0xbfe6f1, foam = 0xffffff },
	wet = 0xc9a96b,
	umbrella = { 0xe5484d, 0xffffff, 0xf2b705, 0xffffff },
	towel = { 0x33b6e8, 0xffffff, 0xe5484d, 0xf2b705 },
	pole = 0xefe6d6, sail = 0xffffff, hull = 0xe5484d,
	grass = 0x7a9a4a,
	puff = { 0xe8cf98, 0xdcbd80, 0xf3e2b8 },
}
S.night.sky = { top = 0x02040b, mid = 0x081127, low = 0x16264a }
S.night.kingWood = { top = 0xfff8dc, light = 0xffe8a6, shade = 0xe1b45c, ["end"] = 0xfff1c4, endShade = 0xcb9c48, grain = 0xf1cf80, grainShade = 0xba8b3c, ring = 0xeec872, bevel = 0xffffff, halo = 0xffcf5c }
S.night.baton = { light = 0xd6c7a4, shade = 0x0a0e1e, shadeAlpha = 0.36, ["end"] = 0xc3b08b, ring = 0x9a8868, rim = 0xf4f2e8 }
S.night.scenery = {
	star = { 0xffffff, 0xfff1d2, 0xd6e4ff, 0xc9d8ff },
	milky = 0x9fb4ff,
	moon = { face = 0xf6f3e4, limb = 0xddd6bd, mare = 0xcfc7ad, halo = 0xc9d8ff },
	shadow = 0x01030a, shadowAlpha = 0.5,
	vignette = 0x010208, vignetteAlpha = 0.55,
	dust = { 0xfff3cf, 0xffd56a, 0xffe9a8, 0xbfefff },
	kingDust = { 0xffe17a, 0xfff2c0, 0xffb938, 0xffffff },
	woods = { pine = 0x050b0c, far = 0x08110f, lit = 0x2a1a0f },
}
S.neon.team = {
	A = { lit = 0xffc94a, dim = 0x7a5b1c, deep = 0xd99a14, dimDeep = 0x4a3710 },
	B = { lit = 0xcf8bff, dim = 0x5f3f7c, deep = 0x9a55d6, dimDeep = 0x3a2650 },
}
S.neon.kingDim = 0x7c2d4c
S.neon.baton = { edge = 0xf2fdff, body = 0x070b12, core = 0x8fefff }
S.neon.scenery = {
	ribbon = { 0xffffff, 0x8ff4ff, 0x2be4ff },
	spark = { 0xffffff, 0xc8fdff, 0x8ff4ff, 0xffe4f0 },
	kingSpark = { 0xff5c9d, 0xff9cc4, 0xffffff, 0xffc94a },
	shadow = 0x000000, shadowAlpha = 0.6,
	arena = { red = 0xff2a55, blue = 0x2f6bff, ridgeTop = 0xff3df0, ridgeLow = 0x3d5bff, ridgeFill = 0x020308,
		trails = { 0xff2a55, 0x2f6bff, 0xff3df0, 0x2be4ff } },
}
S.snow.sky = { top = 0x8fa9c6, low = 0xe8eef4 }
S.snow.cone = { cone = 0xff6a2b, band = 0xffffff, ink = 0x16130f }
S.snow.scenery = {
	sun = { face = 0xfbf5e2, halo = 0xfffae6, haloAlpha = 0.4 },
	bank = 0xf7fafd, bankShade = 0xc9d7e6,
	pine = { leaf = 0x2f5e48, trunk = 0x5a4030, snow = 0xf7fafd, ink = 0x16130f },
	birch = { bark = 0xf4f1ea, ink = 0x16130f },
	shadow = 0x3d4c66,
	flake = 0xffffff,
	puff = { 0xffffff, 0xeef4fb, 0xdfe9f4 },
}
S.tournament.sky = { top = 0x86c3e6, low = 0xe2f2f7 }
S.tournament.cone = { cone = 0xff6a2b, band = 0xffffff, ink = 0x16130f }
S.tournament.scenery = {
	neighbour = { pitch = 0x538f34, stripe = 0x5c993c, line = 0xf4f8ee },
	card = { face = 0xf2eedc, digit = 0x292922 },
	tent = { roof = { 0xffffff, 0x1f3a7a }, leg = 0xd7d0c2 },
	wood = 0xecd2a0,
}

-- Every field line reads on the pitch under it (1.13.8, test_wood; and since 1.13.13
-- look.apply refuses a served look that breaks it): at least LINE_CONTRAST to 1 against
-- the pitch and any stripes, the pitch seen through over its floor where it is see-through
-- (Techno). Mars keeps the web's pale lines on its red ground, just under (2.85:1), until it
-- is asked for: its floor is LINE_KEPT. Black & White is one bit and not measured.
palette.LINE_CONTRAST = 3
palette.LINE_KEPT = { mars = 2.8 }

local function luminance(c)
	local function ch(v)
		v = v / 255
		return v <= 0.04045 and v / 12.92 or ((v + 0.055) / 1.055) ^ 2.4
	end
	return 0.2126 * ch(c >> 16 & 255) + 0.7152 * ch(c >> 8 & 255) + 0.0722 * ch(c & 255)
end

function palette.contrast(a, b)
	local x, y = luminance(a), luminance(b)
	if x < y then x, y = y, x end
	return (x + 0.05) / (y + 0.05)
end

-- A colour seen at opacity `alpha` over `under`, each channel rounded.
local function over(c, alpha, under)
	local out = 0
	for shift = 16, 0, -8 do
		local v = (c >> shift & 255) * alpha + (under >> shift & 255) * (1 - alpha)
		out = out | (math.floor(v + 0.5) << shift)
	end
	return out
end

-- Why scene `id`'s ground `g` breaks the rule, or nil: g.line on its pitch and stripes.
function palette.linesRead(id, g)
	if g.mono or not g.line or not g.pitch then return nil end
	local floor = palette.LINE_KEPT[id] or palette.LINE_CONTRAST
	local pitch = g.pitch
	if g.pitchAlpha then pitch = over(pitch, g.pitchAlpha, g.floor or g.rough or 0) end
	local c = palette.contrast(g.line, pitch)
	if c < floor then
		return string.format("%s's lines are %.2f:1 on its pitch, under %g:1", id, c, floor)
	end
	if g.stripe then
		c = palette.contrast(g.line, g.stripe)
		if c < floor then
			return string.format("%s's lines are %.2f:1 on its stripes, under %g:1", id, c, floor)
		end
	end
	return nil
end

function palette.of(id)
	return palette.scenes[id] or palette.scenes.day
end

tw.palette = palette
