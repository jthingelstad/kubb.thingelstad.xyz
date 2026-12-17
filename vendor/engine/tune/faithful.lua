-- The faithful pieces (built switched off; on for the web and the iPhone in 1.7.0;
-- docs/notes/physics.md "The real pieces"): the physics switches that define the historical
-- session profile, and the turf's hold on a raised kubb's base, at the cost
-- the web and the iPhone can carry (the islands' substeps follow the island's speed,
-- islandSub; the clients compute a throw in sliced calls, docs/SESSION.md "Sliced throws").
-- Pure Lua. Not a host's tune of its own: tune/pointer.lua's apply runs
-- `tw.tune.faithful.apply()` and then tune/faithfulplan.lua's (tune/touch.lua takes
-- pointer's apply, so the web and the iPhone stay alike, hash for hash). The Playdate
-- vendors core/ alone and sets none of these, so it keeps the core's defaults: the 1.4
-- pieces, which its step budget can carry.
--
-- What each switch is, its numbers and its cost: docs/notes/physics.md "The real pieces".
-- world.tune.atTouch stays out of the set (measured not to make grazes independent of the
-- step's phase).
import "core/tw"
import "core/body"
import "core/world"
import "core/collide"
import "core/raising"
import "core/outcome"

local body, world, collide = tw.body, tw.world, tw.collide

local tune = {}

tune.body = {
	realWeights = 0,   -- use the nominal masses in core/piece
	batonEnd = 1,      -- the baton's flat end with a rounded rim (batonRim, 7 mm)
	rimPoints = 8,     -- eight points round each rim (4: up to 4.3 mm of an edge unseen; 8: 1.8)
	rimExact = 1,      -- the rim's deepest point found against a box (0.04 mm)
	bevel = 0,         -- no planar chamfer on the rounded pieces
	rounded = 1,
	crown = 1,
	profileInertia = 1,
	recoverContact = 1,
}
tune.world = {
	-- Contact and motion use the same rounded surfaces as the mesh.
	contactOnPressure = 1,
	contactFrame = 1,
	contactMomentum = 1,
	gravityClock = 1,
	freeTurn = 1,
	airSplit = 1,
	groundDisk = 1,
	supportPatch = 1,
	seatHistory = 1,
	contactIterations = 32,
	warmClosing = 1,
	releaseDig = 1,
	groundSub = 1,
	supportDrag = 1,
	pairDisk = 1,
	coupledDig = 1,
	groundSplit = 1,
	blockSplit = 1,
	blockPatch = 1,
	supportGraph = 1,

	ground = 1,        -- (1.8.0) the pitch is a place: one a match, flat (1.11.0), with patches of
	                   -- harder and softer ground in its material (core/ground; docs/notes/physics.md
	                   -- "The pitch")
	deadLanding = 0,   -- (1.8.0) no catch: a drilled kubb that lands nose first and spinning stops, skids,
	                   -- kicks or tumbles by its contact with the ground, as any body does
	seatHold = 1,      -- a standing kubb's base held by the turf until it slides or lifts
	islands = 8,       -- pieces in reach of another stepped in up to 8 substeps, pair contacts warm started
	islandSub = 0.5,   -- as many substeps as the island's fastest piece needs (its speed over 0.5 m/s,
	                   -- rounded up): 8 for a blow, one for a pile settling; a quarter to a half of
	                   -- the cost of 8 always where pieces touch, the kubb-on-kubb table and the
	                   -- grazes as with 8 (docs/notes/physics.md "The cost where it runs")
}
tune.collide = {
	prismSweep = 1,    -- retained for the optional legacy prism comparison
}

-- Put the set into the core's tune tables. Bodies made before it keep their shapes, so a
-- host applies it once, at start-up, before any world is made. Idempotent.
local applied = false
function tune.apply()
	if applied then return end
	applied = true
	-- Estimated N/m for the first loading of closing corners (docs/PIECES.md).
	world.surfaces.grass.impactStiffness = 85000
	tw.raising.tune.clearPlacements = 1
	tw.outcome.tune.inkastLean = 1
	for k, v in pairs(tune.body) do
		assert(body.tune[k] ~= nil, "no body.tune." .. k)
		body.tune[k] = v
	end
	for k, v in pairs(tune.world) do
		assert(world.tune[k] ~= nil, "no world.tune." .. k)
		world.tune[k] = v
	end
	for k, v in pairs(tune.collide) do
		assert(collide.tune[k] ~= nil, "no collide.tune." .. k)
		collide.tune[k] = v
	end
end

tw.tune = tw.tune or {}
tw.tune.faithful = tune
