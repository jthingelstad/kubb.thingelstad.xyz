-- The scenes (0.14; Jamie, 2026-11-21 and 22: "a Scene should have an allowed set of
-- surfaces and pitch types. This way scenes can have special and unique Kubb sets and
-- pitches... it allows the Playdate 'scene' to become a 1st class object and work in the
-- other games"). The engine's catalogue: for each scene its id, the name a client shows,
-- the surfaces it allows (one the default), the kubb sets it allows (one the default) and
-- a few flags a renderer reads. A scene decides: a match option's surface and set are
-- held to the scene's (scenes.resolve), and a client offers a choice only where the
-- scene leaves one (scenes.choices). Pure: no playdate.*. The Playdate's own look is
-- Black & White (core/matchopts).
--
--   scenes.DEFAULT                  "day" (Park): what a match that names no scene draws
--   scenes.list                     the scenes in the order a card offers them
--   scenes.byId[id]                 an entry, or nil
--   scenes.known(id)                is it one of the catalogue's ids?
--   scenes.get(id)                  its entry; an id the catalogue does not have is Park's
--   scenes.resolve(id, surface, set)  scene id, surface, set: the scene (an unknown id is
--                                   "day"), the surface if the scene allows it (else its
--                                   default), the set likewise
--   scenes.choices(id)              the option keys ("surface", "set") the scene leaves to
--                                   the player: those it allows more than one value of
--   scenes.SURFACES, scenes.SETS    every surface the engine plays and every set it takes
--                                   (sweden and wisconsin are in no scene but still load)
--   scenes.surfaceName[k], setName[k]  the words for them
--
-- An entry: { id, name, surfaces = { ... }, surface, sets = { ... }, set,
--   dark = bool (a dark sky: draw light on dark), ring = bool (a ground impact rings:
--   the session's impacts, docs/SESSION.md), mono = bool (black and white only) }.
-- The stored ids of three scenes are older than their names: day is Park, night is
-- Camping, neon is Techno.
import "core/tw"

local scenes = {}

scenes.DEFAULT = "day"

scenes.SURFACES = { "grass", "sand", "snow", "grid", "foam", "regolith" }
scenes.surfaceName = { grass = "Grass", sand = "Sand", snow = "Snow", grid = "Grid", foam = "Foam", regolith = "Regolith" }
scenes.SETS = { "classic", "usa", "sweden", "minnesota", "wisconsin", "nasa" }
scenes.setName = { classic = "Classic", usa = "USA", sweden = "Sweden", minnesota = "Minnesota",
	wisconsin = "Wisconsin", nasa = "NASA" }

scenes.list = {
	-- what there has always been: a grassy park in daylight
	{ id = "day", group = "everyday", name = "Park", surfaces = { "grass" }, surface = "grass", sets = { "classic" }, set = "classic",
		dark = false, ring = false, mono = false,
		ground = { slope = 0.01, relief = 0.012, scale = 1.2, fine = 0.3, fineScale = 0.35, patch = 1, patchScale = 1.5 } },
	-- Loose sand, the same everywhere (the owner, 2026-12-01: "Beach is just loose sand
	-- consistent everywhere. The water should be ignored."): its seeded fall and relief, no
	-- patches of packed sand, and its wind from any direction as in every other scene.
	{ id = "beach", group = "everyday", name = "Beach", surfaces = { "sand" }, surface = "sand", sets = { "classic" }, set = "classic",
		dark = false, ring = false, mono = false,
		ground = { slope = 0.015, relief = 0.015, scale = 0.9, fine = 0.4, fineScale = 0.3, patch = 0 } },
	-- the night scene: a campsite after dark
	{ id = "night", group = "everyday", name = "Camping", surfaces = { "grass" }, surface = "grass", sets = { "classic" },
		set = "classic", dark = true, ring = false, mono = false,
		ground = { roots = true, slope = 0.02, relief = 0.025, scale = 1.0, fine = 0.35, fineScale = 0.35, patch = 1.3, patchScale = 1.2 } },
	-- a kubb tournament: a grid of pitches all live (the neighbouring pitches are the
	-- session's neighbours.* calls, 0.15.1: docs/notes/tournament.md), the one scene with
	-- the USA set's colouring. No championship's name or logo anywhere
	{ id = "tournament", group = "demanding", name = "Tournament", surfaces = { "grass" }, surface = "grass", sets = { "usa" },
		set = "usa", dark = false, ring = false, mono = false,
		-- a manicured tournament field: exactly flat (the owner, 2026-12-01: "tournament is the
		-- one that should be flat because it is a tournament field that is manicured"); its
		-- turf keeps its thicker and thinner patches
		ground = { slope = 0, relief = 0, patch = 0.5, patchScale = 2 } },
	-- A purpose-built indoor court: a 25 mm foam mat over the floor (1.10.0), flat and
	-- even. The boards' inside faces leave 1 m beside the sidelines and 3.5 m behind
	-- either baseline (including the throwing box).
	{ id = "court", group = "demanding", name = "Court", surfaces = { "foam" }, surface = "foam", sets = { "classic" },
		set = "classic", dark = false, ring = false, mono = false, still = true,
		ground = { slope = 0, relief = 0, patch = 0, obstacles = {
			{ id = "board1", kind = "board", x = -3.525, y = 4, z = 0.15, hx = 0.025, hy = 7.55, hz = 0.15 },
			{ id = "board2", kind = "board", x = 3.525, y = 4, z = 0.15, hx = 0.025, hy = 7.55, hz = 0.15 },
			{ id = "board3", kind = "board", x = 0, y = -3.525, z = 0.15, hx = 3.5, hy = 0.025, hz = 0.15 },
			{ id = "board4", kind = "board", x = 0, y = 11.525, z = 0.15, hx = 3.5, hy = 0.025, hz = 0.15 },
		} } },
	-- Snow keeps the Minnesota-painted set.
	{ id = "snow", group = "demanding", name = "Snow", surfaces = { "snow" }, surface = "snow", sets = { "minnesota" },
		set = "minnesota", dark = false, ring = false, mono = false,
		ground = { slope = 0.01, relief = 0.012, scale = 1.0, fine = 0.35, fineScale = 0.3, patch = 1, patchScale = 1.2 } },
	-- "This IS the Playdate": the plain black and white view, for every game. A scene, its
	-- surface and its set are one unit (Jamie, 2026-12-01), so it plays grass alone, on
	-- Park's pitch (scenes.groundOf)
	{ id = "bw", group = "unreal", name = "Black & White", surfaces = { "grass" }, surface = "grass",
		sets = { "classic" }, set = "classic", dark = false, ring = false, mono = true },
	-- a dark neon grid on an electronic floor, "intentionally flat and electronic, maybe
	-- even magnetic" (the grid surface, core/world), where "when something hits the floor
	-- it should give a visual ring on impact"
	{ id = "neon", group = "unreal", name = "Techno", surfaces = { "grid" }, surface = "grid", sets = { "classic" }, set = "classic",
		dark = true, ring = true, mono = false,
		ground = { slope = 0, relief = 0, patch = 0 } },
	{ id = "mars", group = "unreal", name = "Mars", surfaces = { "regolith" }, surface = "regolith", sets = { "nasa" }, set = "nasa",
		dark = false, ring = false, mono = false, still = true, law = { g = 3.71, drag = 0 },
		ground = { slope = 0.008, relief = 0.014, scale = 1.3, fine = 0.3, fineScale = 0.35, patch = 1, patchScale = 1.2 } },
}

scenes.byId = {}
for _, e in ipairs(scenes.list) do scenes.byId[e.id] = e end

local function has(list, v)
	for _, x in ipairs(list) do if x == v then return true end end
	return false
end

-- This id was intentionally retired without a migration. Other unknown scene
-- ids retain the existing fallback for documents shared across engine versions.
function scenes.unavailable(id)
	if id == "minnesota" then return "The Minnesota scene is unavailable on this engine." end
end

function scenes.known(id)
	return type(id) == "string" and scenes.byId[id] ~= nil
end

function scenes.get(id)
	return (type(id) == "string" and scenes.byId[id]) or scenes.byId[scenes.DEFAULT]
end

function scenes.resolve(id, surface, set)
	local e = scenes.get(id)
	return e.id, has(e.surfaces, surface) and surface or e.surface, has(e.sets, set) and set or e.set
end

function scenes.choices(id)
	local e, out = scenes.get(id), {}
	if #e.surfaces > 1 then out[#out + 1] = "surface" end
	if #e.sets > 1 then out[#out + 1] = "set" end
	return out
end

-- The pitch's shape for a scene and the surface it plays (1.8.0, core/ground): the scene's
-- own, or when the scene allows more than one surface (Black & White) or names none, the
-- shape of the first scene whose default surface it is.
function scenes.groundOf(id, surface)
	local e = scenes.get(id)
	if e.ground and #e.surfaces == 1 and e.surface == (surface or e.surface) then return e.ground end
	surface = surface or e.surface
	for _, s in ipairs(scenes.list) do
		if s.ground and #s.surfaces == 1 and s.surface == surface then return s.ground end
	end
	return {}
end

tw.scenes = scenes
