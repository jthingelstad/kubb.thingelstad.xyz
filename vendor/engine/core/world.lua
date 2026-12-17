-- The physics world (DESIGN 5): 3D rigid bodies on a ground plane, fixed
-- step, impulse-based contacts with Coulomb friction and restitution.
-- Pure Lua: no playdate.*.
--
-- One step (world.step), after Box2D v3's soft-step order with one substep:
--   1. gravity and the gyroscopic term for awake bodies
--   2. contacts: body pairs first (an awake body moving into a sleeping one
--      wakes it), then the ground for every awake body
--   3. prepare the contacts and warm start the ground contacts from the
--      impulses of the step before
--   4. `iterations` sequential-impulse passes with a position bias (pushes
--      overlapping pieces apart, lets speculative contacts close their gap)
--   5. move and turn the bodies
--   6. `relaxIterations` passes without the push bias, so pushing apart
--      does not leave pieces with extra speed (no energy gain)
--   7. restitution, from each contact's approach speed before the solve,
--      with its friction
--   8. rolling resistance and dig, sleep, topple and touch bookkeeping
-- Tipping about an edge, rocking back and falling are all just contacts.
--
-- Surfaces are parameter sets (world.surfaces). "Dig": when a corner, edge
-- or baton end arrives steeply and fast, that contact loses its bounce, gets
-- extra friction for as long as it lasts (it is ploughed in), and the body
-- gets a rolling-resistance lever that fades over digTime (it is plugged).
-- "Bite": an edge or corner that strikes the turf is held sideways by it, an
-- extra friction coefficient that fades as it works loose. Every body meets
-- the ground the same way: a drilled kubb (world.launchDrill) is a plain
-- kubb once it is down; in flight it has the air's turn (world.aeroTurn).
--
-- Usage:
--   local w = world.new{ surface = "grass", pieces = { {id=, kind=, x=, y=, yaw=}, ... } }
--   world.launchBaton(w, x, lineY, swivel, loftDeg, speed, tumbleRate, tiltDeg)
--   while not world.isAtRest(w) do world.step(w) end
--   local r = world.result(w)
import "core/tw"
import "core/quat"
import "core/body"
import "core/collide"
import "core/flight"
import "core/pitch"
import "core/drill"
import "core/ground"

local quat, body, collide = tw.quat, tw.body, tw.collide
local sqrt, abs, min, max, sin, cos, rad, exp = math.sqrt, math.abs, math.min, math.max, math.sin, math.cos, math.rad, math.exp
local floor, ceil = math.floor, math.ceil

local world = {}

world.tune = {
	-- The dead landing (0.11; Jamie, 2026-11-21: "the contact with the ground is
	-- completely on target and doesn't bounce. The roll dynamics can then occur
	-- because a bounce and spin introduces a ton of dynamics you cannot control").
	-- A drilled kubb that meets the turf nose first, spinning about its long axis,
	-- pointing along its travel and not tumbling, is caught: it stops where it
	-- touched, keeps its spin while it lies down, and the spin then rolls it a face
	-- or two aside. One that flies wrong is not caught and bounces as any body does.
	-- The catch is a rule, not contact physics: the plain contact stops the spin in
	-- the step the nose lands (docs/notes/physics.md "The dead landing").
	deadLanding = 1,       -- 0: no catch (the landing of 0.10)
	deadNoseMin = 30,      -- degrees below the horizontal the nose must be at the touch, at least ...
	deadNoseMax = 60,      -- ... and at most
	deadSpinMin = 10,      -- rad/s about the long axis in the air, at least (no taps: the spiral's 3)
	deadTurnMax = 0.8,     -- rad/s of any other turn in the air, at most (a tumbling kubb is not caught)
	deadYawMax = 18,       -- degrees the nose may point off its travel over the ground
	deadSpin = 1,          -- share of the spin it keeps while it lies down
	deadRun = 0,           -- share of its speed over the ground it keeps at the touch
	deadFlat = 0.09,       -- it is lying once its long axis is this near level (sine)
	deadHold = 0.4,        -- s: a caught kubb not lying by now (held up on another) is let go
	deadRoll = 0.6,        -- share of the kept spin that sets it rolling once it lies, without slipping
	kubbSpinHold = 0.05,   -- share of the turf's hold on a rolling kubb that works on its spin about
	                       -- the long axis (1: as 0.10, where the plug stopped the roll in a step)
	dt = 1 / 240,          -- s, the fixed step (DESIGN 5)
	g = 9.81,              -- m/s^2
	iterations = 4,        -- velocity passes per step with the position bias (guess: enough for
	                       -- a kubb on its edge and three-kubb dominoes at 240 Hz)
	relaxIterations = 1,   -- passes without the bias
	contactIterations = 0, -- development: converge each connected set, max passes per stage
	slop = 0.0005,         -- m of overlap left alone (stops resting contacts flickering)
	pushRate = 0.2,        -- fraction of the overlap beyond slop removed per step
	maxPush = 0.5,         -- m/s cap on the push-apart speed
	margin = 0.002,        -- m; contacts are made this far before touching, plus the distance
	                       -- the pieces can close in one step (speculative contacts)
	releaseDig = 0,       -- development: leave the turf plug behind upon detachment
	pairDisk = 0,         -- development: solve wood friction in the full contact plane
	contactMomentum = 0,  -- development: carry solved world angular momentum across a pose change
	contactFrame = 0,     -- development: freeze all contact arms and inertia through rebound
	supportGraph = 0,     -- development: follow pressure through a stack before sleeping
	supportPatch = 0,     -- development: solve simultaneous supports of a rounded block together
	supportDrag = 0,      -- development: share a ground load continuously between side and end
	blockPatch = 0,       -- development: simultaneous rounded block contacts share the load
	blockSplit = 0,       -- development: approach moving rounded blocks before solving impact
	groundSplit = 0,      -- development: separate distinct fast ground arrivals within a substep
	coupledDig = 0,       -- development: solve a rounded block's dig with its ground reaction
	groundDisk = 0,       -- development: solve a block's two ground tangents together
	groundSub = 0,        -- development: use the island step for ground approaches too
	warmClosing = 0,      -- development: discard the last impulse if already separating
	contactOnPressure = 0, -- development: keep free flight and fresh turf until an impulse
	restitutionSpeed = 0.4,-- m/s; slower impacts do not bounce
	batonTurnHold = 1,     -- share of the ground's rolling resistance (surf.roll) that also holds a
	                       -- baton's end-over-end turn on the ground (all of it holds its roll
	                       -- about the long axis; the plug, dig, holds both)
	restitutionIterations = 4, -- bounce passes (one pass over a flat landing's corners overshoots)
	restitutionMaxIterations = 32, -- and when the bounce reaches a row, up to this many: they stop once
	restitutionTol = 1e-4, -- no impulse changes by this (N s); the push crosses a row of four in 10 to 30
	pairMu = 0.4,          -- wood on wood friction, every pair of pieces (kubb on kubb, the king, a baton,
	                       -- a stake): clean dry wood on wood 0.25 to 0.5, oak on oak sliding 0.48 along
	                       -- the grain and 0.32 across it (Engineering ToolBox, friction coefficients).
	                       -- Kubb on kubb was 0.2 (wet wood) from 2026-11-15 to 2026-11-16 so a tight row
	                       -- fell; at 0.4 it stands more (docs/notes/physics.md, "Edge on edge")
	pairE = 0.35,          -- wood on wood bounce: no measured wood on wood figure found; a wooden
	                       -- ball on concrete is 0.60 (The Physics Factbook, 2005) and a block gives
	                       -- up more. 0.2 from 2026-11-15 to 2026-11-16, to hide a bounce solved
	                       -- without the kubb's footing (docs/notes/physics.md, "The pair bounce with its footing")
	pairRoll = 0.002,      -- m: rolling resistance lever for a baton resting on another piece (wood
	                       -- on wood; guess, a fifth of short grass's surf.roll). Without it a
	                       -- baton lying in the groove of two lying batons rolled there with
	                       -- nothing to stop it, rocked at the sleep threshold and held the
	                       -- throw open to maxTime (the Gym gate's unsettled throw, 2026-11-22;
	                       -- docs/notes/physics.md, "A baton rocking in a groove"); from the
	                       -- first step since 1.0 (from 4 s into a throw in 0.18)
	warm = 0.9,            -- fraction of last step's ground impulses applied up front
	gyro = true,           -- gyroscopic term (torque-free precession; implicit, stable)
	freeTurn = 0,          -- exact symmetric-top motion between contacts, absent air torque
	airSplit = 0,          -- development: symmetric air kicks around this many exact free turns,
	                       -- or 0 for the original flightTurns integrator
	flightTurns = 4,       -- a drilled kubb's turn in flight (the air's turn, the gyroscopic term
	                       -- and its attitude) is stepped this many times a step: a drill spinning
	                       -- at 25 rad/s or more precesses too far in one 1/240 s step (docs/notes/physics.md,
	                       -- "Physics", "The turn in flight")
	sleepLin = 0.03,       -- m/s: below this ...
	sleepAng = 0.3,        -- rad/s: ... and this ...
	sleepTime = 0.25,      -- s: ... for this long while touching something: the body sleeps
	flatTol = 0.002,       -- m: a box held by the ground alone sleeps only on a face, its corners
	                       -- within this of each other (the contact margin; resting faces read
	                       -- under 0.5 mm, edge and corner balances 20 mm and more)
	wakeLin = 0.05,        -- m/s: a touching awake body moving faster than this (or turning
	wakeAng = 0.5,         -- faster than this, rad/s) wakes a sleeping one
	toppleDeg = 5,         -- toppled: the long axis came within this of parallel to the ground
	pitchHalfWidth = 2.5,  -- m (DESIGN 2)
	pitchLength = 8,
	outMargin = 0.04,      -- m beyond a pitch line before a center counts as out (base kubbs
	                       -- stand centered on the baselines)
	maxTime = 12,          -- s before an unfinished throw reaches its deadline
	gravityClock = 0,     -- development: allow equal free-fall times on low-gravity pitches
	islands = 0,           -- n > 0 (built switched off; tune/faithful.lua): the island, every awake piece within
	                       -- reach of another piece, is stepped in n substeps of dt / n, its pair contacts
	                       -- warm started substep to substep and step to step; the rest once (world.step,
	                       -- docs/notes/physics.md "The real pieces"). 0: one step for all, as before
	islandWarm = 1,        -- (with islands) 0: the pair contacts start each substep at zero, as without
	islandSpeed = 0,       -- (with islands) m/s: an island whose every piece is slower than this (its
	                       -- speed and its turn at its radius) is stepped once, warm started, not in
	                       -- substeps (a pile settling); 0: always in substeps (the faithful set's)
	islandSub = 0,         -- (with islands) m/s: the island takes as many substeps as its fastest piece
	                       -- needs to move no more than this much a step's worth in each (its speed over
	                       -- this, rounded up), at most islands and at least one; 0: always islands
	atTouch = 0,           -- 1 (1.5.0, built switched off): a fast baton's contacts with a box are met
	                       -- again at the moment of touch (atTouch), and a footing a blow drives into
	                       -- the ground inside the step bounces (docs/notes/physics.md "The real pieces")
	seatHold = 0,          -- 1 (built switched off; 1.6.0 at the earliest): a standing kubb set on the turf is seated in
	                       -- it (the owner, owner-2026-11-28#s14, #s15: a raised kubb is pressed into
	                       -- the grass, its bottom 2 to 3 cm in the turf): the ground contacts of its
	                       -- base hold it sideways with the surface's seatMu more friction, until the
	                       -- base has slid seatSlide or lifted seatLift (the turf torn), for good
	                       -- (docs/notes/physics.md "The real pieces")
	seatSlide = 0.005,     -- m the base slides before the turf lets it go
	seatLift = 0.003,      -- m it lifts
	seatHistory = 0,      -- carry the original grip or its loss across throws
	seatOn = 1,            -- 1 (as shipped from 1.0.0): a kubb standing plumb leans in its seat in
	                       -- the turf, up to its surface's `seat` (world.seat). 0: kubbs stand
	                       -- plumb, as before 1.0. The owner, 2026-11-22: "yes turn on the kubbs
	                       -- too stable"
	ground = 0,            -- 1 (1.8.0, built switched off; tune/faithful.lua): the pitch is a place (core/ground):
	                       -- flat (the plane z = 0, since 1.11.0), with patches of harder and softer
	                       -- ground (and thicker and thinner turf) that set each contact's friction,
	                       -- bounce and yield, one pitch a match from its seed (world.new's
	                       -- opts.ground; else the surface's default pitch, seed 0). In place of the
	                       -- texture's hashed cells, its bump tilt and the seat's hashed lean
	                       -- (docs/notes/physics.md "The pitch"). 0: the plane with the texture, as before
	stakeHeight = body.kinds.stake.length,    -- m above the ground (6 inches, Jamie 2026-11-14); stakes are fixed posts of radius pitch.stakeRadius
	-- the air's drag on a thrown piece per kind (world.airDrag) is
	-- tw.flight.tune.dragK, the figure the aim solves with
	aeroK = 0.00022,       -- the air's turn on a drilled kubb in flight (world.aeroTurn): rho (k2 - k1)
	                       -- volume: half the slender-body (Munk) moment of a 7 x 7 x 15 cm block (k2 - k1
	                       -- about 0.5), which overstates a bluff block; an estimate. It turns the long axis
	                       -- broadside to the air, so a kubb with too little spin tumbles
}

-- Ground surfaces: one parameter set each (DESIGN 5). All guesses, to be
-- tuned on hardware in stages 2 and 4.
--   mu          Coulomb friction, wood on the ground
--   e           restitution (bounce)
--   dig         how strongly a steep, fast arrival digs in (0 = never). The
--               dig amount of a new contact is dig * steepness * ramp, where
--               steepness = approach speed / contact speed (1 = straight in)
--               and ramp goes 0 -> 1 between digSpeed and digSpeed + digRamp
--   digSpeed, digRamp  m/s
--   digLever    m; rolling resistance lever (per unit dig) a dug-in body gets
--   impactStiffness  optional N/m normal loading scale for rounded blocks.
--               A missing or nonpositive value leaves the plane rigid.
--   digTime     s; how fast that lever fades
--   roll        m; rolling resistance lever for the round baton at all times
--   boxRoll     (optional; foam) m: rolling resistance lever for a box (a kubb, the king)
--               on a soft surface, its edge sunk into it, under the ground's push as the
--               baton's roll is; absent, a box has only the dig's fading lever
--   texture     (optional) what a flat plane leaves out (Jamie, 2026-11-14:
--               "in a real game there is always random stuff because of the
--               surface"). The ground is cut into `cell`-sized patches, each
--               with its own values from a hash of the patch and the throw's
--               seed (world.groundSeed), read only when a contact is new:
--     muVar, eVar, digVar  a patch's friction, bounce and dig vary by up to
--               this share either way (clumps, bare spots, soft ground)
--     bump      the patch's tilt: a steep landing (approach faster than
--               bumpSpeed m/s) meets ground sloped up to bump (times its
--               steepness squared) each way, and that step's push and friction
--               lean with it, so it is turned and nothing is added
--     drag      1/s: a piece lying on the ground with its full weight loses
--               this share of its ground speed and spin a second. With
--               supportDrag, the side's share of the load sets this rate
--               and the end's share sets the footMu and hold effects below.
--     grip, gripSpeed  1/s and m/s: and this much more a second below
--               gripSpeed, so it stops instead of creeping
--     footMu, footSpeed  (optional; snow) a piece standing on an end
--               whose foot slides faster than footSpeed m/s ploughs: a
--               resistance at the foot of at most footMu times the ground's
--               push, so it tips the way it is going where the surface's own
--               friction is too low to tip it
--     bite      an edge or corner that strikes the turf cuts into it and is
--               held sideways by it: an extra friction coefficient on that
--               contact, ramped like dig by the edge's own arrival speed and
--               scaled by pointed() (0 on a face)
--     biteTime  s: how fast the hold weakens while the edge stays down
--     plough    1/s per m (optional): the drag grows with the distance a piece
--               has slid since it last left the ground (snow piles up in front
--               of it), so a slide starts slick and ends heavy
--     hold      1/s (optional; grid): a kubb or the king standing on an end
--               on the ground loses this share of
--               its turn about the level axes a second, at its full weight (its
--               rocking: pressed more lightly, less). A rate, not a lever, so it
--               never holds a piece balanced past its edge: a glancing touch
--               settles sooner, and one that tips it past the balance still fells it
world.surfaces = {
	grass = {
		name = "grass", mu = 0.7, e = 0.15,
		dig = 1.0, digSpeed = 0.3, digRamp = 1.5, digLever = 0.006, digTime = 0.15,
		bite = 0.7, biteTime = 0.05,
		roll = 0.01,
		seat = 2,         -- degrees: a standing kubb leans up to this in its seat (tune.seatOn; an estimate: a lawn's dips under a 7 cm foot, 1 to 3 mm)
		seatMu = 0.6,     -- (tune.seatHold) the turf round a seated base: more friction at its foot (an estimate)
		texture = { cell = 0.25, muVar = 0.3, eVar = 0.5, digVar = 0.5, bump = 0.12, bumpSpeed = 0.8,
			drag = 2.5, grip = 12, gripSpeed = 0.5 },
		-- (tune.ground) the material's variation across a pitch's patches, at a scene's patch 1:
		-- thick turf grips (muVar) and drags (dragVar) more, hard ground gives back more
		-- (eVar) and yields less (digVar); the basis is docs/notes/physics.md "The pitch"
		field = { muVar = 0.15, eVar = 0.3, digVar = 0.4, dragVar = 0.4 },
	},
	-- sand (DESIGN 5): very high dig, almost no bounce or slide; pieces plug where
	-- they land, so placement is all in the air. Its texture: soft and packed
	-- spots (dig varies a lot), ridges and footprints that turn a landing more
	-- than grass does, and sand that drags hard and grabs.
	sand = {
		name = "sand", mu = 0.9, e = 0.03,
		dig = 3.0, digSpeed = 0.2, digRamp = 1.0, digLever = 0.03, digTime = 0.5,
		bite = 2, biteTime = 0.1,
		roll = 0.03,
		seat = 3,         -- degrees: a standing kubb leans up to this in its seat (tune.seatOn; an estimate: a foot pressed into loose sand)
		seatMu = 0.6,     -- (tune.seatHold) loose sand round a pressed base (an estimate; sand's own mu is 0.9)
		texture = { cell = 0.2, muVar = 0.25, eVar = 0.4, digVar = 0.7, bump = 0.18, bumpSpeed = 0.6,
			drag = 6, grip = 20, gripSpeed = 0.6 },
		field = { muVar = 0, eVar = 0, digVar = 0, dragVar = 0 },   -- loose sand, the same everywhere (1.10.0)
	},
	-- snow (Jamie, 2026-11-14): packed snow is slick to a fast piece, but soft:
	-- a steep landing plugs, almost nothing bounces, and a sliding piece ploughs
	-- snow ahead of it, so it starts fast and stops heavy. Icy and soft patches
	-- (friction and dig vary most of all here).
	snow = {
		name = "snow", mu = 0.25, e = 0.02,
		dig = 2.5, digSpeed = 0.3, digRamp = 1.2, digLever = 0.025, digTime = 0.4,
		bite = 0, biteTime = 0.05,
		roll = 0.004,
		seat = 1.5,       -- degrees: a standing kubb leans up to this in its seat (tune.seatOn; an estimate: packed snow, a foot set down in a footprint)
		seatMu = 0.45,    -- (tune.seatHold) a footprint in packed snow holds the base (an estimate: snow's own mu is 0.25)
		texture = { cell = 0.3, muVar = 0.5, eVar = 0.3, digVar = 0.8, bump = 0.1, bumpSpeed = 0.8,
			drag = 0.6, grip = 4, gripSpeed = 0.3, plough = 1.5,
			footMu = 0.3, footSpeed = 0.3 },
		field = { muVar = 0.3, eVar = 0.3, digVar = 0.5, dragVar = 0.3 },   -- icy and soft snow
	},
	-- grid (0.14; the Techno scene's floor, Jamie 2026-11-22: "I think the surface should
	-- feel intentionally flat and electronic, maybe even magnetic"). A built floor, not
	-- turf: no texture (every patch alike, no bumps, no dig and no bite, so the same throw
	-- does the same thing every time), lower friction and little drag so a landed piece
	-- glides straight and farther than on grass, a hard grip below gripSpeed so a slow
	-- piece stops dead (the magnet), and a hold on a standing kubb's rocking so a
	-- glancing touch settles or falls quickly. mu stays over the 0.47 a kubb's footprint
	-- needs to tip, so a shoved kubb falls rather than skating (snow needs footMu for
	-- that). docs/notes/physics.md "The grid".
	grid = {
		name = "grid", mu = 0.55, e = 0.05,
		dig = 0, digSpeed = 0.3, digRamp = 1, digLever = 0, digTime = 0.15,
		bite = 0, biteTime = 0.05,
		roll = 0.002,
		seat = 0,         -- degrees: a standing kubb leans up to this in its seat (tune.seatOn; a hard floor: none)
		seatMu = 0,       -- (tune.seatHold) a hard floor holds nothing
		texture = { cell = 0.25, muVar = 0, eVar = 0, digVar = 0, bump = 0, bumpSpeed = 1e9,
			drag = 0.6, grip = 60, gripSpeed = 0.7, hold = 6 },
		field = { muVar = 0, eVar = 0, digVar = 0, dragVar = 0 },   -- a built floor: the same everywhere
	},
	-- Foam (1.10.0; the owner, 2026-12-01: "assume a 1" foam pad is on the floor"): a soft,
	-- low-rebound 25 mm EVA mat, the kind laid to protect the pieces and the floor, on a rigid
	-- slab: flat, the same everywhere and elastic (it keeps no mark). A landing first spends
	-- dustWork J/kg in the mat's hysteresis (the regolith's layer mechanism, dustRestitution)
	-- and what is left comes back with restitution e; a baton's and a box's edge sink into it,
	-- so both roll against a lever of several millimetres. The figures, how they were derived
	-- and which are estimates: docs/notes/scenes.md "Court".
	foam = {
		name = "foam", mu = 0.9, e = 0.2, dustWork = 6.5, roll = 0.004, boxRoll = 0.004,
		dig = 0, digSpeed = 0.3, digRamp = 1, digLever = 0, digTime = 0.1,
		seat = 0, seatMu = 0,
		texture = { cell = 1, muVar = 0, eVar = 0, digVar = 0, bump = 0, bumpSpeed = 1e9,
			drag = 0, grip = 0, gripSpeed = 0 },
		field = { muVar = 0, eVar = 0, digVar = 0, dragVar = 0 },
	},
	-- A thin loose layer over duricrust. Specific work through the layer = depth x
	-- resisting acceleration (docs/notes/scenes.md). The crust returns a share
	-- of the normal energy left after the loose material has yielded.
	regolith = {
		name = "regolith", mu = 0.6, e = 0.4, dustWork = 0.015 * 20,
		dig = 0, digSpeed = 0.3, digRamp = 1, digLever = 0, digTime = 0.1,
		roll = 0.006, seat = 0, seatMu = 0,
		texture = { cell = 0.25, muVar = 0, eVar = 0, digVar = 0, bump = 0, bumpSpeed = 1e9,
			drag = 0, grip = 0, gripSpeed = 0 },
		field = { muVar = 0.15, eVar = 0.10, digVar = 0, dragVar = 0 },
	},
	-- ICE (stage 7, not built): very low friction for the Minnesota slide,
	-- something like mu = 0.05, e = 0.1, dig = 0, roll = 0.0005. Add it
	-- here as another parameter set; nothing else should need to change.
}
-- The surfaces a game can be played on, in the order they are offered (core/scenes
-- decides which a scene allows).
world.SURFACES = tw.scenes.SURFACES

-- Normal kinetic energy per unit contact mass is v²/2. Crossing the loose
-- layer costs dustWork J/kg. Only the remaining energy reaches the crust.
local function dustRestitution(e, v, dustWork)
	local v2 = v * v
	if v >= 0 or v2 <= 2 * dustWork then return 0 end
	return e * sqrt(1 - 2 * dustWork / v2)
end

-- Optional profiling (the device autobench): set world.prof to a table
-- from world.newProf(clock) and world.step adds the seconds of each phase
-- into it. nil (the default) costs one test per phase.
world.prof = nil
world.PHASES = { "forces", "pairs", "ground", "prepare", "solve", "integrate", "relax",
	"restitution", "store", "tail", "lone" }
function world.newProf(clock)
	local p = { clock = clock, narrow = 0 }
	for _, k in ipairs(world.PHASES) do p[k] = 0 end
	return p
end

-- The awake set's epoch: bumped whenever any body in any world wakes, falls
-- asleep or is added. A world caches what the lone-flight test needs (the one
-- awake body, the highest point of everything else) and rebuilds it when
-- the epoch has moved. A sleeping body is never moved by hand; if one ever
-- is, call world.touch() so the cache is rebuilt.
local epoch = 0
function world.touch() epoch = epoch + 1 end

-- ---------------------------------------------------------------------------
-- Building a world

function world.new(opts)
	opts = opts or {}
	local surf = opts.surface or "grass"
	if type(surf) == "string" then surf = assert(world.surfaces[surf], "unknown surface " .. surf) end
	-- opts.texture = false: the surface as a flat plane (tests of one piece of
	-- mechanics; tools/groundstats --flat)
	if opts.texture == false and surf.texture then
		local flat = {}
		for k, v in pairs(surf) do flat[k] = v end
		flat.texture = nil
		surf = flat
	end
	local scene = tw.scenes.get(opts.scene or (opts.ground and opts.ground.scene))
	local windX = scene.still and 0 or opts.windX or 0
	local windY = scene.still and 0 or opts.windY or 0
	local w = {
		law = scene.law,
		bodies = {}, n = 0, byId = {},
		surface = surf,
		time = 0, steps = 0,
		projectile = nil,
		firstContact = nil,   -- the projectile's first contact: {t, x, y, z, with}
		firstHit = nil,       -- its first contact with another body: same fields
		contacts = 0,         -- contacts in the last step (for the bench)
		awakeCount = 0,       -- awake bodies in the last step
		bouncePasses = 0,     -- bounce passes run so far (stage 7; for the bench)
		groundSeed = opts.groundSeed or 0,   -- the ground texture's seed (world.launch sets it
		groundSeedFixed = opts.groundSeed ~= nil,   -- from the throw unless one is given here)
		-- the wind (m/s, horizontal): it pushes the thrown piece until its
		-- first contact (airDrag); none, and it meets still air
		windX = windX, windY = windY,
		windOn = windX ~= 0 or windY ~= 0,
		pitch = false, patches = false,
	}
	-- (tune.ground) the pitch: opts.ground (core/ground's, the match's), seen from opts.side's
	-- frame; with none, the surface's default pitch (seed 0). It is the plane z = 0 (1.11.0)
	-- without the texture's hashed cells and bumps (w.pitch), and w.patches is the view its
	-- material is read through, or false where the pitch has the same material everywhere.
	-- opts.ground = false or opts.texture = false: the plane with the surface's texture
	local G = opts.ground
	if world.tune.ground > 0 and G ~= false and opts.texture ~= false then
		G = G or tw.ground.get(0, opts.scene, surf.name)
		w.pitch = true
		if G.patched then w.patches = tw.ground.view(G, opts.side) end
	end
	if opts.stakes ~= false then world.addStakes(w) end
	-- Fixtures belong to the pitch.
	local fixtures = G and G.obstacles
	if G == nil then fixtures = tw.scenes.groundOf(nil, surf.name).obstacles end
	if fixtures and opts.fixtures ~= false then
		for _, f in ipairs(fixtures) do
			local b = world.addBody(w, f.kind, f.id,
				{ shape = body.BOX, hx = f.hx, hy = f.hy, hz = f.hz, mass = 1, static = true })
			local x, y = f.x, f.y
			if opts.side == "B" then x, y = -x, tw.pitch.length - y end
			body.setPose(b, x, y, f.z, 1, 0, 0, 0)
			b.fixture = true
		end
	end
	for _, p in ipairs(opts.pieces or {}) do world.addPiece(w, p) end
	return w
end

-- The six pitch stakes (core/pitch) as static posts, ids stake1 .. stake6.
-- They never move or wake; anything touching one marks it touched.
function world.addStakes(w)
	local h, r = world.tune.stakeHeight, tw.pitch.stakeRadius
	for i, s in ipairs(tw.pitch.stakes) do
		local b = world.addBody(w, "stake", "stake" .. i)
		b.r = r
		b.hl = h / 2 - r
		b.radius = h / 2
		if b.rim > 0 then body.rodRim(b, b.rim) end
		body.setPose(b, s.x, s.y, h / 2, 1, 0, 0, 0)
		b.awake = false
	end
end

function world.addBody(w, kind, id, shape)
	epoch = epoch + 1
	local b = body.new(kind, id, shape)
	w.n = w.n + 1
	b.index = w.n
	w.bodies[w.n] = b
	w.byId[b.id] = b
	return b
end

-- A kubb's seat (tune.seatOn, 1.0): the turf under a kubb is never quite level, so a
-- kubb standing plumb (set down or raised: its pose a turn about the vertical alone)
-- leans up to its surface's `seat` degrees in a direction of its own, seeded from where
-- it stands, the same each time a world is built there, in either side's view. It rests on the
-- edge it leans to; struck, it is the ordinary physics' (a nudge rocks it back plumb: the
-- turf gave), and once it has moved it keeps the pose it came to rest in. The king, a
-- baton and a kubb that is not plumb are as given. surface: a world.surfaces entry or
-- its name. pitch (tune.ground; world.new's w.pitch): on the pitch a kubb or the king set
-- down plumb stands plumb on the flat ground, seated, with no lean drawn from a hash.
-- Returns the pose and whether it was seated. The session's pieces (what a client draws
-- while nothing plays) use the same, so a kubb does not jump when a throw's world is built.
local COS_SEAT <const> = 0.866   -- cos 30 degrees: a kubb standing within this of upright is seated (tune.seatHold)

function world.seat(surface, kind, x, y, qw, qx, qy, qz, pitch, anchor)
	-- A new placement can lean or seat in the turf. Restoring an
	-- existing contact must not move it, even if it is exactly upright.
	if kind == "kubb" and world.tune.seatHistory > 0 and anchor ~= nil then return qw, qx, qy, qz, false end
	if type(surface) == "string" then surface = world.surfaces[surface] end
	if pitch then
		return qw, qx, qy, qz, (kind == "kubb" or kind == "king") and qx == 0 and qy == 0
	end
	local deg = surface and surface.seat or 0
	if kind ~= "kubb" or qx ~= 0 or qy ~= 0 or world.tune.seatOn <= 0 or deg <= 0 then
		return qw, qx, qy, qz, false
	end
	-- the same kubb whichever side's view the world is built in (core/frame: side B's is
	-- the half turn about the pitch's centre, -x, 8 - y): seeded from the point as side A
	-- sees it, and the lean's direction turned with the frame
	local len, flip = world.tune.pitchLength, false
	if y < len / 2 or (y == len / 2 and x < 0) then x, y, flip = -x, len - y, true end
	local h = world.seedFrom(x, y)
	local lean = rad(deg) * ((h & 1023) / 1023)
	local dir = 2 * math.pi * (((h >> 10) & 1023) / 1024)
	if flip then dir = dir + math.pi end
	local lw, lx, ly, lz = quat.fromAxisAngle(-sin(dir), cos(dir), 0, lean)
	qw, qx, qy, qz = quat.mul(lw, lx, ly, lz, qw, qx, qy, qz)
	return qw, qx, qy, qz, true
end

-- A grip can only have started with the foot against the ground. Its
-- center is at most one tilted half-diagonal above the contact point.
-- Use the same foot, slide and lift as the running solver. Allow only
-- roundoff from encoding the pose and changing throwing ends.
function world.validSeat(p, a)
	local k, t = body.kinds.kubb, world.tune
	local eps = 1e-10
	local qw, qx, qy, qz = p.qw, p.qx, p.qy, p.qz
	if abs(qw^2 + qx^2 + qy^2 + qz^2 - 1) > eps then return false end
	local _, _, ux, _, _, uy, _, _, uz = quat.toMatrix(qw, qx, qy, qz)
	if abs(uz) <= COS_SEAT or p.toppled then return false end
	local maxZ = sqrt((k.hx^2 + k.hy^2) * (1 - COS_SEAT^2))
	if a.z < -eps or a.z > maxZ + eps then return false end
	local h = uz > 0 and k.hz or -k.hz
	local dx, dy, dz = p.x - h * ux - a.x, p.y - h * uy - a.y, p.z - h * uz - a.z
	return dx^2 + dy^2 <= (t.seatSlide + eps)^2 and dz <= t.seatLift + eps
		and p.z - h * uz >= -t.slop - eps
end

-- Add a piece at rest on the ground. p = { id, kind, x, y, yaw } stands a
-- kubb or king up (a baton lies along yaw); or give a full pose
-- p.qw, p.qx, p.qy, p.qz (z is then chosen so it rests on the ground unless
-- p.z is given). Pieces start asleep.
function world.addPiece(w, p)
	local b = world.addBody(w, p.kind, p.id)
	local qw, qx, qy, qz = p.qw, p.qx, p.qy, p.qz
	if not qw then
		qw, qx, qy, qz = quat.fromAxisAngle(0, 0, 1, p.yaw or 0)
		if p.kind == "baton" then
			-- lie down: local z (the segment) along the yaw direction
			local tw_, tx, ty, tz = quat.fromAxisAngle(1, 0, 0, -math.pi / 2)
			qw, qx, qy, qz = quat.mul(qw, qx, qy, qz, tw_, tx, ty, tz)
		end
	end
	local seated
	local anchor = p.seatAnchor
	if world.tune.seatHistory <= 0 then anchor = nil end
	qw, qx, qy, qz, seated = world.seat(w.surface, p.kind, p.x or 0, p.y or 0, qw, qx, qy, qz, w.pitch, anchor)
	body.setPose(b, p.x or 0, p.y or 0, 0, qw, qx, qy, qz)
	if p.z and not seated then
		b.z = p.z
	else
		b.z = -body.lowestZ(b)
	end
	b.awake = false
	-- a piece that is already down (from an earlier throw) stays toppled
	b.toppled = p.toppled or (b.shape == 1 and (body.lying(b, sin(rad(world.tune.toppleDeg))) or body.wouldFall(b)))
	b.wasToppled = b.toppled
	-- (tune.seatHold) a kubb standing on an end is seated in the turf: its base, the end on
	-- the ground, and that end's ground contact slots (core/collide: a box's corners 1 to 4
	-- at local -z and 5 to 8 at +z; a bevelled box's ring 1 to 8 and 9 to 16)
	local sm = w.surface.seatMu or 0
	if anchor ~= false and world.tune.seatHold > 0 and p.kind == "kubb" and sm > 0 and not b.toppled and abs(b.r33) > COS_SEAT then
		local s = (b.r33 > 0) and 1 or -1
		local per = (b.bevel > 0) and 8 or 4
		b.seated = true
		b.seatLo = (s > 0) and 1 or (per + 1)
		b.seatHi = b.seatLo + per - 1
		b.seatS = s
		if anchor then
			b.seatX, b.seatY, b.seatZ = anchor.x, anchor.y, anchor.z
		else
			b.seatX, b.seatY, b.seatZ = b.x - s * b.hz * b.r13, b.y - s * b.hz * b.r23, b.z - s * b.hz * b.r33
		end
	end
	return b
end

local function wake(b)
	if not b.awake and not b.static then
		epoch = epoch + 1
		b.awake = true
		b.everAwake = true
		b.sleepTime = 0
	end
end
world.wake = wake

-- Launch a projectile body (baton or kubb) with a full pose and velocity.
-- Angular velocity is in the world frame.
-- The ground texture's seed for a throw: from the launch itself, so the same
-- throw meets the same ground (replays, tests) and every other throw its own.
local function seedFrom(...)
	local h = 0x2545F491
	for _, v in ipairs { ... } do
		h = (h ~ math.floor(v * 4096)) * 0x9E3779B1 & 0x7fffffff
	end
	return h
end
world.seedFrom = seedFrom

function world.launch(w, kind, id, x, y, z, qw, qx, qy, qz, vx, vy, vz, wx, wy, wz)
	local b = world.addBody(w, kind, id)
	body.setPose(b, x, y, z, qw, qx, qy, qz)
	body.setVelocity(b, vx, vy, vz, wx, wy, wz)
	if not w.groundSeedFixed then w.groundSeed = seedFrom(x, y, vx, vy, vz, wx, wy, wz) end
	wake(b)
	b.touched = true
	w.projectile = b
	b.dragK = tw.flight.tune.dragK[kind] or 0
	if w.law then b.dragK = b.dragK * w.law.drag end
	return b
end

-- Unit horizontal direction of the swivel and the launch direction at the
-- loft (the same conventions as core/flight).
local function launchDir(swivel, loftDeg)
	local e = rad(loftDeg)
	local ce = cos(e)
	return sin(swivel) * ce, cos(swivel) * ce, sin(e)
end

-- The baton launch from stage 1's swing outputs: it leaves the hand at
-- (x, lineY, flight.tune.handHeight) heading along the swivel at the loft,
-- held upright, turning end over end at tumbleRate (rad/s) with the top end
-- tipping forward. tiltDeg tilts the plane it turns in about the line of
-- flight (0 = clean end over end, 90 = a flat helicopter): the angular
-- velocity is about the tilted axis, so a helicopter really spins flat.
-- h, fwd and tip (nil: handHeight at (x, lineY), upright): the hand's height,
-- how far ahead along the swivel it lets go, and how far (rad) the baton leans
-- forward from upright in its turning plane (flight.handAt, a short throw).
-- Returns the pose and velocities as 13 numbers.
function world.batonLaunchState(x, lineY, swivel, loftDeg, speed, tumbleRate, tiltDeg, h, fwd, tip)
	local dx, dy = sin(swivel), cos(swivel)
	local lx, ly, lz = launchDir(swivel, loftDeg)
	local tau = rad(tiltDeg or 0)
	-- A motionless turn plane for a level, end-on cylinder changes only
	-- the arbitrary roll of its local axes. Give equivalent launches
	-- identical frames. Keep the measured tilt in the action for replay.
	if body.tune.rounded > 0 and tw.flight.levelGrip(tumbleRate, tip) then
		tau = 0
	end
	-- u: "up" of the turning plane, z turned about d toward the right by tau
	local rx, ry = dy, -dx
	local st, ct = sin(tau), cos(tau)
	local ux, uy, uz = rx * st, ry * st, ct
	-- k = d x u, the axis the baton turns about
	local kx, ky, kz = dy * uz, -dx * uz, dx * uy - dy * ux
	local kn = sqrt(kx * kx + ky * ky + kz * kz)
	kx, ky, kz = kx / kn, ky / kn, kz / kn
	-- local axes: x = k, y = d, z = u (the baton starts along u)
	local qw, qx, qy, qz
	if tip and tip ~= 0 then
		-- leaning forward by tip in the turning plane: z = u cos + d sin, y = d cos - u sin
		local ct2, st2 = cos(tip), sin(tip)
		qw, qx, qy, qz = quat.fromAxes(kx, ky, kz,
			dx * ct2 - ux * st2, dy * ct2 - uy * st2, -uz * st2,
			ux * ct2 + dx * st2, uy * ct2 + dy * st2, uz * ct2)
	else
		qw, qx, qy, qz = quat.fromAxes(kx, ky, kz, dx, dy, 0, ux, uy, uz)
	end
	h = h or tw.flight.tune.handHeight
	if fwd then x, lineY = x + fwd * dx, lineY + fwd * dy end
	return x, lineY, h, qw, qx, qy, qz,
		speed * lx, speed * ly, speed * lz,
		-tumbleRate * kx, -tumbleRate * ky, -tumbleRate * kz
end

function world.launchBaton(w, x, lineY, swivel, loftDeg, speed, tumbleRate, tiltDeg, id, h, fwd, tip)
	return world.launch(w, "baton", id or "baton",
		world.batonLaunchState(x, lineY, swivel, loftDeg, speed, tumbleRate, tiltDeg, h, fwd, tip))
end

-- A lobbed kubb (stage 3's simple inkast; drilling and the cut are stage 4):
-- the same launch as a clean baton, upright in the hand and turning end
-- over end at tumbleRate, as body `id` (the kubb's own id).
function world.launchKubb(w, id, x, lineY, swivel, loftDeg, speed, tumbleRate)
	return world.launch(w, "kubb", id,
		world.batonLaunchState(x, lineY, swivel, loftDeg, speed, tumbleRate, 0))
end

-- A drilled kubb (core/drill), launched the way a baton is: a plain rigid
-- body released from the swing, and the world does the rest (2026-11-16,
-- Jamie: "we didn't treat Kubb throws with the same physics as baton
-- throws"). It leaves the hand at (x, lineY, handHeight) along the swivel at
-- the loft, held by its back end with its long axis pointing down the line,
-- the nose noseDownDeg below the horizontal (a kubb hanging from the hand at
-- the end of an underhand swing), rolled rollDeg about that axis (0: a face
-- flat to the side). The wrist's snap spins it about the long axis at
-- spinRate (rad/s; + = clockwise seen from behind). Nothing is solved back
-- from the landing: a fast spiral is a gyroscope, so the kubb lands about
-- as it left the hand, nose first; the air's turn (world.aeroTurn) tumbles
-- one with too little spin. wobbleRate (rad/s) is a jerky swing's nose-up
-- turn about the right-hand axis; dPitch, dYaw (about the kubb's own up) and
-- dSpin (rad/s) are the swing's own scatter of the release turn, and
-- dNoseDeg of its attitude. Returns the pose and velocities as 13 numbers.
function world.drillLaunchState(x, lineY, swivel, loftDeg, speed, noseDownDeg, rollDeg, spinRate, wobbleRate,
		dPitch, dYaw, dSpin, dNoseDeg)
	dPitch, dYaw, dSpin = dPitch or 0, dYaw or 0, dSpin or 0
	local dx, dy = sin(swivel), cos(swivel)
	local lx, ly, lz = launchDir(swivel, loftDeg)
	local a = rad(noseDownDeg + (dNoseDeg or 0))
	local ca, sa = cos(a), sin(a)
	-- local z: the long axis, nose forward and down; r: the right-hand side
	local zx, zy, zz = dx * ca, dy * ca, -sa
	local rx, ry, rz = dy, -dx, 0
	-- local y = z x r (so r x y = z), then both turned by the roll about z
	local yx, yy, yz = zy * rz - zz * ry, zz * rx - zx * rz, zx * ry - zy * rx
	local c, s = cos(rad(rollDeg or 0)), sin(rad(rollDeg or 0))
	local Xx, Xy, Xz = c * rx + s * yx, c * ry + s * yy, c * rz + s * yz
	local Yx, Yy, Yz = -s * rx + c * yx, -s * ry + c * yy, -s * rz + c * yz
	local qw, qx, qy, qz = quat.fromAxes(Xx, Xy, Xz, Yx, Yy, Yz, zx, zy, zz)
	-- the turn: the spiral about z, a nose-up pitch about r (the wobble and
	-- the scatter's), a yaw about the kubb's own up (y, unrolled)
	local sp, pr = spinRate + dSpin, wobbleRate + dPitch
	return x, lineY, tw.flight.tune.handHeight, qw, qx, qy, qz,
		speed * lx, speed * ly, speed * lz,
		sp * zx + pr * rx + dYaw * yx, sp * zy + pr * ry + dYaw * yy, sp * zz + pr * rz + dYaw * yz
end

-- The swing's scatter of a drill's release: four normals (sd 1) from the
-- launch and the ground's seed when a test or tool fixed it, so a throw is
-- the same every time it is replayed and every other throw its own.
local function drillScatter(w, x, lineY, swivel, loftDeg, speed, spinRate, wobbleRate)
	local h = seedFrom(x, lineY, swivel, loftDeg, speed, spinRate, wobbleRate,
		w.groundSeedFixed and w.groundSeed or 0)
	local s = h % 2147483647
	if s <= 0 then s = s + 2147483646 end
	local function u()
		s = (s * 48271) % 2147483647
		return (s - 1) / 2147483646
	end
	for _ = 1, 4 do u() end
	local function normal()
		local u1 = u()
		if u1 < 1e-12 then u1 = 1e-12 end
		return sqrt(-2 * math.log(u1)) * cos(2 * math.pi * u())
	end
	return normal(), normal(), normal(), normal()
end

-- launchDrill throws kubb `id` with drillLaunchState and the swing's scatter
-- (drill.tune: pitchSdDps, yawSdDps, spinSd, noseSdDeg, each times
-- 1 + scatterJerk x the jerk read from wobbleRate against drill.tune.wobbleRate).
-- On the ground it is a plain kubb, like any other piece.
function world.launchDrill(w, id, x, lineY, swivel, loftDeg, speed, noseDownDeg, rollDeg, spinRate,
		wobbleRate, scatter)
	local dt = tw.drill.tune
	wobbleRate = wobbleRate or 0
	local dp, dy, ds, dn = 0, 0, 0, 0
	if scatter ~= 0 then
		local jerk = min(1, abs(wobbleRate / dt.wobbleRate))
		local k = (1 + dt.scatterJerk * jerk) * (scatter or 1)
		local n1, n2, n3, n4 = drillScatter(w, x, lineY, swivel, loftDeg, speed, spinRate, wobbleRate)
		dp, dy = n1 * rad(dt.pitchSdDps) * k, n2 * rad(dt.yawSdDps) * k
		ds, dn = n3 * dt.spinSd * k, n4 * dt.noseSdDeg * k
	end
	local b = world.launch(w, "kubb", id, world.drillLaunchState(x, lineY, swivel, loftDeg, speed,
		noseDownDeg, rollDeg, spinRate, wobbleRate,
		dp, dy, ds, dn))
	b.aeroK = world.tune.aeroK
	if w.law then b.aeroK = b.aeroK * w.law.drag end
	return b
end

-- ---------------------------------------------------------------------------
-- The solver's contacts
--
-- Speed on the device (docs/notes/physics.md "Physics", device costs): a Lua function
-- call costs about 9 us there, a C call (math.sqrt, math.abs, math.min) about
-- 4 us and every switch to another table a cache miss, so the hot paths below
-- are written out in full: no helper calls per pair, per contact or per pass,
-- comparisons instead of math.abs/min/max, and each solver contact is one
-- record (the array part of one table, read with constant indices) rather than
-- sixty parallel arrays. The arithmetic is the same as the plain version, term
-- for term and in the same order, so results are unchanged. Ground contacts
-- (normal +z, tangents +x and +y, nothing on the other side) and contacts
-- with a sleeping or static body (nothing moves on the other side) skip the
-- terms that are zero.

local C = collide.C
local cA, cB, cSlot = C.A, C.B, C.slot
local cPx, cPy, cPz, cNx, cNy, cNz, cSep = C.px, C.py, C.pz, C.nx, C.ny, C.nz, C.sep

-- Record fields. Kind: 1 ground, 2 two awake bodies, 3 B asleep or static.
local K_A <const>, K_B <const>, K_KIND <const>, K_IDX <const> = 1, 2, 3, 4
local K_NX <const>, K_NY <const>, K_NZ <const> = 5, 6, 7
local K_T1X <const>, K_T1Y <const>, K_T1Z <const>, K_T2X <const>, K_T2Y <const>, K_T2Z <const> = 8, 9, 10, 11, 12, 13
-- A's angular terms: (ra x d) and I^-1 (ra x d) for d = n, t1, t2; then B's
local K_ANX <const>, K_ANY <const>, K_ANZ <const>, K_WANX <const>, K_WANY <const>, K_WANZ <const> = 14, 15, 16, 17, 18, 19
local K_A1X <const>, K_A1Y <const>, K_A1Z <const>, K_WA1X <const>, K_WA1Y <const>, K_WA1Z <const> = 20, 21, 22, 23, 24, 25
local K_A2X <const>, K_A2Y <const>, K_A2Z <const>, K_WA2X <const>, K_WA2Y <const>, K_WA2Z <const> = 26, 27, 28, 29, 30, 31
local K_BNX <const>, K_BNY <const>, K_BNZ <const>, K_WBNX <const>, K_WBNY <const>, K_WBNZ <const> = 32, 33, 34, 35, 36, 37
local K_B1X <const>, K_B1Y <const>, K_B1Z <const>, K_WB1X <const>, K_WB1Y <const>, K_WB1Z <const> = 38, 39, 40, 41, 42, 43
local K_B2X <const>, K_B2Y <const>, K_B2Z <const>, K_WB2X <const>, K_WB2Y <const>, K_WB2Z <const> = 44, 45, 46, 47, 48, 49
local K_MN <const>, K_MT1 <const>, K_MT2 <const> = 50, 51, 52   -- effective masses
local K_BIAS <const>, K_RELAX <const> = 53, 54                  -- velocity targets with and without the push
local K_V0 <const>, K_MU <const>, K_E <const> = 55, 56, 57
local K_LN <const>, K_LT1 <const>, K_LT2 <const> = 58, 59, 60   -- accumulated impulses
local K_LNMAX <const> = 61                                      -- largest normal impulse seen
local K_REST <const> = 62                                       -- a bounce pass's velocity target
local K_U <const> = 63                                          -- (tune.atTouch) a ground contact's approach in the
                                                                -- bias passes, before its own push
-- A rim baton's end (body.tune.batonEnd) meets a face or the ground at up to four points
-- of its rim: those records are one manifold (solveManifold), its friction solved once at
-- its centre of pressure. Read only in a step that has a manifold (MANIFOLDS).
local K_GN <const> = 64      -- 0 alone; n > 1 the first record of a manifold of n; -1 a later one
local K_G1 <const> = 65      -- 65 .. 72: the manifold's records' places in REC, the first first
local K_GH <const> = 73      -- a later record: the first's place in REC
local K_PX <const>, K_PY <const>, K_PZ <const> = 74, 75, 76   -- the contact point
local K_TW <const> = 77      -- the manifold's accumulated twist impulse about its normal
local K_GF <const> = 78      -- the step in which the bounce passes take the manifold whole
local K_PS <const> = 79      -- the contact's gap (B's own surface is sep along -n from the point)
local K_LW <const>, K_LW1 <const>, K_LW2 <const> = 80, 81, 82   -- (tune.islands) a pair contact's impulses
                                                                -- before the bounce passes: its warm start
local K_DIG <const> = 83     -- candidate rolling lever (m) for the first press on a patch
local MF_MAX <const> = 8     -- the most records a manifold takes (body.tune.rimPoints)

local REC = {}   -- the records of this step's active contacts, 1 .. nRec (reused)
local MANIFOLDS = false      -- this step has a manifold of two or more records
local GH, GE = {}, {}        -- the manifolds' first records (places in REC) and their ends, 1 .. nGH
local nGH = 0
local nRec = 0
-- (tune.atTouch, read at each step's start) the switch and tune.restitutionSpeed
local AT_ON, RS_IN = false, 0.4
local BOUNCE = {}   -- the records a bounce pass solves, 1 .. nBounce (reused)

-- Per body, filled each step: position, bounding radius, awake, speed bound.
local BX, BY, BZ, BR, AW, SPD, NXT = {}, {}, {}, {}, {}, {}, {}
local DRAG = { ends = {}, first = {}, last = {} }   -- end share and span of loaded ground records
-- Per awake body, its velocity before this step's forces (world.step stage 1),
-- for the trapezoid move of a body with no contact (stage 5)
local OVX, OVY, OVZ = {}, {}, {}
local OWX, OWY, OWZ = {}, {}, {}
local function rememberMotion(b, i)
	OVX[i], OVY[i], OVZ[i] = b.vx, b.vy, b.vz
	if world.tune.contactMomentum > 0 then
		b.gyroX, b.gyroY, b.gyroZ = 0, 0, 0
	end
	if world.tune.freeTurn > 0 then
		OWX[i], OWY[i], OWZ[i] = b.wx, b.wy, b.wz
	end
end
-- Bodies woken in this step's pair loop (indices), and for each the index below
-- which its pairs with sleepers were passed untested (world.step).
local WK, WLO = {}, {}
local WT, WPOS = {}, {}
-- (tune.islands) which bodies a run of the step takes: SEL 0 every awake body, 1 the
-- island (b.isle == ISLE), 2 the rest; ISL: this step is the islands' (runs stamped by
-- w.runs, each body's own last run, b.runPrev); EX: an awake body another run takes
local SEL, ISL, ISLE = 0, false, 0
local WARMP = true   -- tune.islandWarm
local DEADOK = false -- (tune.islands) the dead landing's rule has yet to run this step
local EX = {}
local cFeat = C.feat

-- Implicit gyroscopic step (Bullet's computeGyroscopicImpulseImplicit_Body):
-- one Newton step of I w' = I w - dt w' x I w' in the body frame. Keeps a
-- spinning baton or kubb precessing correctly without blowing up.
-- The air's drag on the thrown piece in flight (audit 8, 2026-11-16; the
-- wind, Jamie and Tyler, 2026-11-14): k |r| r with r = wind - v, the air's
-- velocity past it, and k = 0.5 rho Cd A / m per kind (b.dragK,
-- tw.flight.tune.dragK, where the figures and their sources are). Still air
-- or wind, the same quadratic drag; the aim solves with it in still air
-- (flight.carry). Applied by world.step and the lone step alike, right after gravity, only to
-- w.projectile until its first contact: after that the
-- pieces move slowly and briefly through the air (a kubb knocked flying at
-- 3 m/s for 0.3 s would lose about 5 cm/s) and the ground's forces dwarf it.
local function airDrag(w, b, dt)
	local k = b.dragK
	local rx, ry, rz = w.windX - b.vx, w.windY - b.vy, -b.vz
	local kd = k * dt * sqrt(rx * rx + ry * ry + rz * rz)
	b.vx, b.vy, b.vz = b.vx + kd * rx, b.vy + kd * ry, b.vz + kd * rz
end
world.airDrag = airDrag

-- Integrate the centre only when no contact impulse acted on the body.
local function moveFree(b, vx, vy, vz, h)
	b.x, b.y, b.z = b.x + (vx + b.vx) * h, b.y + (vy + b.vy) * h, b.z + (vz + b.vz) * h
end

-- Clean baton in the vertical plane of its launch. Use the world's actual
-- fixed steps, including the order of gravity and drag. Interpolate inside a
-- step rather than changing the simulation rate with the number of dashes.
-- No geometry, impacts, rotation or wind enter this centre-line preview.
function world.batonArc(speed, loft, h, law, duration, n, ranges, heights)
	local dt, g = world.tune.dt, law and law.g or world.tune.g
	local _, dy, dz = launchDir(0, loft)
	local air = { windX = 0, windY = 0 }
	local b = { x = 0, y = 0, z = h, vx = 0, vy = speed * dy, vz = speed * dz,
		dragK = tw.flight.tune.dragK.baton * (law and law.drag or 1) }
	ranges[0], heights[0] = 0, h
	local t, y, z = 0, 0, h
	for i = 1, n do
		local at = duration * i / n
		while t < at do
			y, z = b.y, b.z
			local vy, vz = b.vy, b.vz
			b.vz = vz - g * dt
			airDrag(air, b, dt)
			moveFree(b, 0, vy, vz, 0.5 * dt)
			t = t + dt
		end
		local f = 1 - (t - at) / dt
		ranges[i], heights[i] = y + f * (b.y - y), z + f * (b.z - z)
	end
end

-- The air's turn on the thrown piece in flight (2026-11-16, "Drilling"): a
-- block moving at an angle to its long axis is turned broadside by the air
-- (the slender-body, Munk, moment), tau = K (v . z)(v x z) with z the long
-- axis and K = rho (k2 - k1) volume (world.tune.aeroK per kind). A spiral
-- turns that into a precession, so the nose follows the flight path; with
-- too little spin the kubb tumbles. Applied like airDrag: only to
-- w.projectile until its first contact. The step applies it in substeps,
-- in the kubb's frame (flightTurn); this is the same term in world axes.
local function aeroTurn(w, b, dt)
	local k = b.aeroK
	if not k or k == 0 then return end
	local vx, vy, vz = b.vx, b.vy, b.vz
	if w.windOn then vx, vy = vx - w.windX, vy - w.windY end
	local zx, zy, zz = b.r13, b.r23, b.r33
	local s = k * dt * (vx * zx + vy * zy + vz * zz)
	-- angular impulse s (v x z), through the world inverse inertia
	local tx, ty, tz = s * (vy * zz - vz * zy), s * (vz * zx - vx * zz), s * (vx * zy - vy * zx)
	b.wx = b.wx + b.i11 * tx + b.i12 * ty + b.i13 * tz
	b.wy = b.wy + b.i12 * tx + b.i22 * ty + b.i23 * tz
	b.wz = b.wz + b.i13 * tx + b.i23 * ty + b.i33 * tz
end
world.aeroTurn = aeroTurn

local function gyro(b, dt)
	local r11, r12, r13, r21, r22, r23, r31, r32, r33 =
		b.r11, b.r12, b.r13, b.r21, b.r22, b.r23, b.r31, b.r32, b.r33
	local wx, wy, wz = b.wx, b.wy, b.wz
	-- body frame
	local ox = r11 * wx + r21 * wy + r31 * wz
	local oy = r12 * wx + r22 * wy + r32 * wz
	local oz = r13 * wx + r23 * wy + r33 * wz
	local Ix, Iy, Iz = b.Ix, b.Iy, b.Iz
	local ix, iy, iz = Ix * ox, Iy * oy, Iz * oz
	-- f = dt * (o x I o)
	local fx = dt * (oy * iz - oz * iy)
	local fy = dt * (oz * ix - ox * iz)
	local fz = dt * (ox * iy - oy * ix)
	if fx * fx + fy * fy + fz * fz < 1e-20 then return end
	-- J = I + dt (skew(o) I - skew(I o))
	local a11 = Ix
	local a12 = dt * (-oz * Iy + iz)
	local a13 = dt * (oy * Iz - iy)
	local a21 = dt * (oz * Ix - iz)
	local a22 = Iy
	local a23 = dt * (-ox * Iz + ix)
	local a31 = dt * (-oy * Ix + iy)
	local a32 = dt * (ox * Iy - ix)
	local a33 = Iz
	-- solve J d = f (Cramer)
	local c11 = a22 * a33 - a23 * a32
	local c12 = a23 * a31 - a21 * a33
	local c13 = a21 * a32 - a22 * a31
	local det = a11 * c11 + a12 * c12 + a13 * c13
	if det < 1e-30 and det > -1e-30 then return end
	local inv = 1 / det
	local dx = (c11 * fx + (a13 * a32 - a12 * a33) * fy + (a12 * a23 - a13 * a22) * fz) * inv
	local dy = (c12 * fx + (a11 * a33 - a13 * a31) * fy + (a13 * a21 - a11 * a23) * fz) * inv
	local dz = (c13 * fx + (a12 * a31 - a11 * a32) * fy + (a11 * a22 - a12 * a21) * fz) * inv
	ox, oy, oz = ox - dx, oy - dy, oz - dz
	b.wx = r11 * ox + r12 * oy + r13 * oz
	b.wy = r21 * ox + r22 * oy + r23 * oz
	b.wz = r31 * ox + r32 * oy + r33 * oz
end

-- A drilled kubb's turn in flight (the projectile with an air's turn,
-- b.aeroK, until its first contact), in n substeps of dt / n: a kubb
-- spinning at 25 rad/s or more precesses too far in one 1/240 s step
-- (docs/notes/physics.md, "Physics", "The turn in flight"). It works in the kubb's own
-- frame, where both terms are cheap: the air's velocity past it (the wind
-- less its own velocity, constant over the step) is turned against the
-- kubb's spin each substep, the air's turn (aeroTurn's tau = K (v.z)(v x z))
-- is a kick to the two cross axes, and the gyroscopic term of a body with a
-- square section (Ix = Iy, every kubb) is an exact turn of the cross spin at
-- (Ix - Iz) wz / Ix (Euler's equations; Cayley's rotation, which keeps its
-- size). The attitude takes each substep's spin (q <- q + hs/2 q (0, w));
-- it is normalized and the rotation matrix, world inverse inertia and world
-- spin are made once at the end. Called by the lone step and by world.step's
-- stage 5, so the two stay identical; stage 1 applies neither term to it.
-- The original integrator below stays available for replay.
local function flightTurn(w, b, dt, n, useGyro)
	-- Normalizing a first-order quaternion step turns a spinning face by
	-- 2 atan(|w| h / 2) instead of |w| h. A check of the nose alone misses
	-- that phase loss. Split the air torque symmetrically around the same
	-- exact free motion used between bounces. The relative air velocity
	-- stays fixed over dt, but each kick sees the updated attitude.
	local parts = world.tune.airSplit
	if parts > 0 and useGyro and b.Ix == b.Iy then
		local h = dt / parts
		aeroTurn(w, b, 0.5 * h)
		for i = 1, parts do
			body.freeTurn(b, b.wx, b.wy, b.wz, h)
			-- Adjacent half kicks at the same attitude combine.
			aeroTurn(w, b, i == parts and 0.5 * h or h)
		end
		return
	end
	local hs = dt / n
	local h = 0.5 * hs
	local r11, r12, r13, r21, r22, r23, r31, r32, r33 =
		b.r11, b.r12, b.r13, b.r21, b.r22, b.r23, b.r31, b.r32, b.r33
	-- spin and the air's velocity past it, in the kubb's frame
	local wx, wy, wz = b.wx, b.wy, b.wz
	local ox = r11 * wx + r21 * wy + r31 * wz
	local oy = r12 * wx + r22 * wy + r32 * wz
	local oz = r13 * wx + r23 * wy + r33 * wz
	local vx, vy, vz = b.vx, b.vy, b.vz
	if w.windOn then vx, vy = vx - w.windX, vy - w.windY end
	local ux = r11 * vx + r21 * vy + r31 * vz
	local uy = r12 * vx + r22 * vy + r32 * vz
	local uz = r13 * vx + r23 * vy + r33 * vz
	local ka = (b.aeroK or 0) * hs
	local iIx, iIy = b.iIx, b.iIy
	-- the cross spin turns at gz x wz a second (0 without the gyroscopic term)
	local gz = useGyro and (b.Ix - b.Iz) * iIx * hs or 0
	local qw, qx, qy, qz = b.qw, b.qx, b.qy, b.qz
	for _ = 1, n do
		-- the air's turn: tau = K (v . z)(v x z), z the long axis = (0, 0, 1)
		local s = ka * uz
		ox, oy = ox + s * uy * iIx, oy - s * ux * iIy
		-- the gyroscopic term: (ox, oy) turned by -gz oz (Cayley)
		local t = 0.5 * gz * oz
		local d = 1 / (1 + t * t)
		local c, sn = (1 - t * t) * d, 2 * t * d
		ox, oy = c * ox + sn * oy, c * oy - sn * ox
		-- the attitude: q <- q + hs/2 q (0, o)
		qw, qx, qy, qz = qw - h * (qx * ox + qy * oy + qz * oz),
			qx + h * (qw * ox + qy * oz - qz * oy),
			qy + h * (qw * oy + qz * ox - qx * oz),
			qz + h * (qw * oz + qx * oy - qy * ox)
		-- the air's velocity in the turned frame: u <- u - hs o x u, to second order
		local cx, cy, cz = oy * uz - oz * uy, oz * ux - ox * uz, ox * uy - oy * ux
		local ex, ey, ez = oy * cz - oz * cy, oz * cx - ox * cz, ox * cy - oy * cx
		ux, uy, uz = ux - hs * cx + h * hs * ex, uy - hs * cy + h * hs * ey, uz - hs * cz + h * hs * ez
	end
	local qn = sqrt(qw * qw + qx * qx + qy * qy + qz * qz)
	if qn < 1e-12 then
		qw, qx, qy, qz = 1, 0, 0, 0
	else
		qn = 1 / qn
		qw, qx, qy, qz = qw * qn, qx * qn, qy * qn, qz * qn
	end
	b.qw, b.qx, b.qy, b.qz = qw, qx, qy, qz
	local xx, yy, zz = qx * qx, qy * qy, qz * qz
	local xy, xz, yz = qx * qy, qx * qz, qy * qz
	local xw, yw, zw = qw * qx, qw * qy, qw * qz
	r11, r12, r13 = 1 - 2 * (yy + zz), 2 * (xy - zw), 2 * (xz + yw)
	r21, r22, r23 = 2 * (xy + zw), 1 - 2 * (xx + zz), 2 * (yz - xw)
	r31, r32, r33 = 2 * (xz - yw), 2 * (yz + xw), 1 - 2 * (xx + yy)
	b.r11, b.r12, b.r13, b.r21, b.r22, b.r23, b.r31, b.r32, b.r33 = r11, r12, r13, r21, r22, r23, r31, r32, r33
	local ia, ic, ie = iIx, iIy, b.iIz
	b.i11 = r11 * r11 * ia + r12 * r12 * ic + r13 * r13 * ie
	b.i12 = r11 * r21 * ia + r12 * r22 * ic + r13 * r23 * ie
	b.i13 = r11 * r31 * ia + r12 * r32 * ic + r13 * r33 * ie
	b.i22 = r21 * r21 * ia + r22 * r22 * ic + r23 * r23 * ie
	b.i23 = r21 * r31 * ia + r22 * r32 * ic + r23 * r33 * ie
	b.i33 = r31 * r31 * ia + r32 * r32 * ic + r33 * r33 * ie
	-- the spin back in the world frame, by the new attitude
	b.wx = r11 * ox + r12 * oy + r13 * oz
	b.wy = r21 * ox + r22 * oy + r23 * oz
	b.wz = r31 * ox + r32 * oy + r33 * oz
end

-- How pointed the body meets the ground, 0..1. A box flat on a face is 0
-- (the load spreads, nothing digs); on an edge at 45 degrees or on a corner,
-- 1. A baton lying flat is 0; at 45 degrees or steeper, end first, 1.
local SQRT_HALF = math.sqrt(0.5)
local function pointed(b)
	if b.shape == 1 then
		local m = max(abs(b.r31), abs(b.r32), abs(b.r33))
		return min(1, (1 - m) / (1 - SQRT_HALF))
	end
	return min(1, abs(b.r33) / SQRT_HALF)
end
world.pointed = pointed

local function noteContact(w, b, other, px, py, pz)
	local rec = { t = w.time, x = px, y = py, z = pz, with = other and other.id or "ground" }
	if not w.firstContact then w.firstContact = rec end
	if other and not w.firstHit then w.firstHit = rec end
end

-- One sequential-impulse pass over records 1 .. n of list (REC, or the
-- bounce pass's BOUNCE), each held to its target r[tk] (K_BIAS, K_RELAX or
-- K_REST): the normal impulse, then the friction, capped at mu times the
-- normal impulse accumulated so far. Returns the largest change it made to
-- any impulse (N s), for the bounce passes' convergence test.
local friction = {}  -- shared by the single-point and patch solvers below

-- A rim end's manifold (K_GN, set in world.step's prepare): the records of one end of a
-- rim baton against the ground or one other piece, normals alike. Solved together, as a
-- flat face meets a plane: their normal impulses solved as one small system in each pass (so
-- the push is shared as the face's pressure is, not taken by whichever point comes first),
-- then the friction once at their centre of pressure (the points' impulse-weighted mean),
-- capped at mu times their whole push, and a twist about the normal held by the same
-- friction over the points' mean distance from that centre. The friction is kept on each
-- record in proportion to its push (the same force and moment as the one at the centre),
-- so the warm start, the bounce passes and the store take it as before. Solved point by
-- point, four points one after another took the friction in sequence, and a face landing
-- square on the ground was pushed aside (0.57 m/s from a plumb drop; docs/notes/physics.md
-- "The real pieces"). Returns the largest change it made to any impulse.
local MF_EPS <const> = 1e-6
local MS, MB, MF, MV, ML, ML0, MA, MI = { pivots = {} }, {}, {}, {}, {}, {}, {}, {}   -- (reused: no tables a step)
-- A contact's arms and inverse inertia are fixed at preparation. The
-- integrator advances the bodies before relaxation and restitution.
-- Use that same frame for the centre of pressure and the twist too.
local function manifoldFrame(b)
	local f = b.manifoldFrame
	if not f then f = {}; b.manifoldFrame = f end
	f.x, f.y, f.z = b.x, b.y, b.z
	f.i11, f.i12, f.i13 = b.i11, b.i12, b.i13
	f.i22, f.i23, f.i33 = b.i22, b.i23, b.i33
end

-- Factor the active contact matrix with partial pivoting. The lower
-- triangle stores multipliers in the order applied. A later pivot swaps
-- only the remaining columns, leaving earlier operations in place.
local function factorPatch(matrix, lu, n)
	for row = 1, n do
		local dst, src = (row-1)*MF_MAX, (MI[row]-1)*MF_MAX
		for col = 1, n do lu[dst+col] = matrix[src+MI[col]] end
		lu[dst+row] = lu[dst+row] * (1 + MF_EPS) + 1e-12
	end
	for c = 1, n do
		local base = (c-1)*MF_MAX
		local p, pv = c, abs(lu[base+c])
		for row = c+1, n do
			local v = abs(lu[(row-1)*MF_MAX+c])
			if v > pv then p, pv = row, v end
		end
		lu.pivots[c] = p
		if p ~= c then
			local other = (p-1)*MF_MAX
			for j = c, n do lu[base+j], lu[other+j] = lu[other+j], lu[base+j] end
		end
		local d = lu[base+c]
		for row = c+1, n do
			local off = (row-1)*MF_MAX
			local f = lu[off+c] / d
			lu[off+c] = f
			if f ~= 0 then
				for j = c+1, n do lu[off+j] = lu[off+j] - f * lu[base+j] end
			end
		end
	end
end

-- The arms, normals and inverse masses belong to the prepared contact
-- frame. Only the right-hand side changes between solver passes. Reuse
-- storage on the pooled head record, rebuilding it at every preparation.
local function preparePatch(h)
	local n = h[K_GN]
	local b = h[K_KIND] == 2 and h[K_B]
	local MK = h.matrix
	if not MK then
		MK = { full = { pivots = {} } }
		h.matrix = MK
	end
	local im2 = h[K_A].im + (b and b.im or 0)
	for k = 1, n do
		local rk = REC[h[K_G1 + k - 1]]
		-- A slanted rim under load can develop high sliding friction.
		-- That friction can lift the rim faster than the pressure itself.
		-- Bound the ratio of those normal speed changes by mu |Knt|/Knn.
		-- Compute once in the contact frame for each point in this patch.
		rk.rimFeedback = nil
		if world.tune.pairDisk > 0 and h[K_KIND] == 1 and h[K_A].shape == 2 then
			local cx = rk[K_ANX] * rk[K_WA1X] + rk[K_ANY] * rk[K_WA1Y]
			local cy = rk[K_ANX] * rk[K_WA2X] + rk[K_ANY] * rk[K_WA2Y]
			local scale = rk[K_MU] * rk[K_MN]
			-- With aligned sliding feedback k the remaining signed error
			-- factor is 1 - (1+k)/sqrt(1+k^2), bounded by sqrt(2)-1
			-- in magnitude. The correction tends to a full pass at k=0.
			rk.rimFeedback = sqrt(1 + scale*scale*(cx*cx + cy*cy))
		end
		for j = k, n do
			local rj = REC[h[K_G1 + j - 1]]
			local v = im2 * (rk[K_NX] * rj[K_NX] + rk[K_NY] * rj[K_NY] + rk[K_NZ] * rj[K_NZ])
				+ rk[K_ANX] * rj[K_WANX] + rk[K_ANY] * rj[K_WANY] + rk[K_ANZ] * rj[K_WANZ]
			if b then v = v + rk[K_BNX] * rj[K_WBNX] + rk[K_BNY] * rj[K_WBNY] + rk[K_BNZ] * rj[K_WBNZ] end
			MK[(k - 1) * MF_MAX + j], MK[(j - 1) * MF_MAX + k] = v, v
		end
	end
	for k = 1, n do MI[k] = k end
	factorPatch(MK, MK.full, n)
end

-- In two perpendicular directions along the face, a friction push
-- along one changes slip along both. Include the off-diagonal term
-- of J I^-1 J^T. Otherwise the chosen coordinate axes affect a slide.
function friction.crossMass(b,x,y,z,u,v,w)
	return x*(b.i11*u + b.i12*v + b.i13*w) + y*(b.i12*u + b.i22*v + b.i23*w)
		+ z*(b.i13*u + b.i23*v + b.i33*w)
end

-- A friction disk has no preferred basis. Comparing components
-- separately can end a pass early simply by rotating the pitch.
-- Keep the core's component test when using its axis solver.
function DRAG.tangentChange(dm, dx, dy)
	if world.tune.pairDisk > 0 or world.tune.groundDisk > 0 then
		local d2 = dx*dx + dy*dy
		if d2 > dm*dm then return sqrt(d2) end
		return dm
	end
	return max(dm, abs(dx), abs(dy))
end

local function solveManifold(tk, h)
	local n, kind = h[K_GN], h[K_KIND]
	local a = h[K_A]
	local b = (kind == 2) and h[K_B] or nil
	local dm = 0
	local ima = a.im
	local avx, avy, avz, awx, awy, awz = a.vx, a.vy, a.vz, a.wx, a.wy, a.wz
	local imb, bvx, bvy, bvz, bwx, bwy, bwz = 0, 0, 0, 0, 0, 0, 0
	if b then imb, bvx, bvy, bvz, bwx, bwy, bwz = b.im, b.vx, b.vy, b.vz, b.wx, b.wy, b.wz end
	-- the normal impulses, solved together: the manifold's n x n system K l = target - v_free
	-- (K's entries are n_k . n_j (ima + imb) + (ra_k x n_k) . I^-1 (ra_j x n_j) + B's), each
	-- push held at zero or more by dropping the most negative from the set solved and taking
	-- back a point that then sinks (an active set: at most a few rounds for four points). A
	-- face's four points are a singular system (three ways to move, four pushes): MF_EPS
	-- on the diagonal picks the least pushes that do it, alike at alike points.
	for q = 0, n - 1 do
		local r = REC[h[K_G1 + q]]
		local nx, ny, nz = r[K_NX], r[K_NY], r[K_NZ]
		local vn = (avx - bvx) * nx + (avy - bvy) * ny + (avz - bvz) * nz
			+ awx * r[K_ANX] + awy * r[K_ANY] + awz * r[K_ANZ]
		if b then vn = vn - bwx * r[K_BNX] - bwy * r[K_BNY] - bwz * r[K_BNZ] end
		if AT_ON and tk == K_BIAS and kind == 1 then
			local own = r[K_LN] / r[K_MN]
			if own <= RS_IN then
				local u = vn - own
				if u < r[K_U] then r[K_U] = u end
			end
		end
		MV[q + 1], ML0[q + 1] = vn, r[K_LN]
	end
	local MK = h.matrix
	-- the velocity each point would have with none of the manifold's pushes, less its target
	for k = 1, n do
		local v = MV[k]
		for j = 1, n do v = v - MK[(k - 1) * MF_MAX + j] * ML0[j] end
		MF[k] = REC[h[K_G1 + k - 1]][tk] - v   -- what K l must make
		MA[k] = true
	end
	-- Dropping a negative point and adding a closing point can cycle
	-- on a nearly flat patch. The last trial may balance a large push
	-- against a large pull. Clipping off the pull would create energy.
	-- If the fast search stalls, check the subsets (at most eight
	-- points) for nonnegative loads and no closing unloaded point.
	local fast, best = 2*n + 2, math.huge
	local limit = fast + (1 << n)
	for pass = 1, limit do
		if pass > fast then
			local mask = pass - fast - 1
			for k = 1, n do MA[k] = (mask & (1 << (k-1))) ~= 0 end
		end
		-- solve the active set (apply the recorded row operations to MB)
		local na = 0
		for k = 1, n do
			if MA[k] then na = na + 1; MI[na] = k end
		end
		-- The first pass uses every point. A reduced system has its own
		-- scratch, so it cannot overwrite the next pass's full factor.
		local lu = MK.full
		if na ~= n then
			lu = MS
			factorPatch(MK, lu, na)
		end
		for c = 1, na do MB[c] = MF[MI[c]] end
		for c = 1, na do
			local p = lu.pivots[c]
			if p ~= c then MB[c], MB[p] = MB[p], MB[c] end
			for row = c + 1, na do
				local f = lu[(row - 1) * MF_MAX + c]
				if f ~= 0 then MB[row] = MB[row] - f * MB[c] end
			end
		end
		for c = na, 1, -1 do
			local v = MB[c]
			for c2 = c + 1, na do v = v - lu[(c - 1) * MF_MAX + c2] * MB[c2] end
			MB[c] = v / lu[(c - 1) * MF_MAX + c]
		end
		for k = 1, n do ML[k] = 0 end
		local worst, wk = 0, 0
		for a1 = 1, na do
			local k = MI[a1]
			ML[k] = MB[a1]
			if MB[a1] < worst then worst, wk = MB[a1], k end
		end
		if wk > 0 then
			MA[wk] = false
		else
			-- a point left out that the pushes now drive into the other piece comes back
			local sink, sk = -1e-9, 0
			for k = 1, n do
				if not MA[k] then
					local v = -MF[k]
					for j = 1, n do v = v + MK[(k - 1) * MF_MAX + j] * ML[j] end
					if v < sink then sink, sk = v, k end
				end
			end
			if sk == 0 then break end
			if pass > fast and -sink < best then
				-- Retain the feasible loads with the least residual in
				-- case roundoff prevents a strict solution. The empty
				-- subset is always feasible. MV is now free scratch.
				best = -sink
				for k = 1, n do MV[k] = ML[k] end
			end
			MA[sk] = true
		end
		if pass == limit then
			for k = 1, n do ML[k] = MV[k] end
		end
	end
	for q = 0, n - 1 do
		local r = REC[h[K_G1 + q]]
		local nx, ny, nz = r[K_NX], r[K_NY], r[K_NZ]
		local lam = ML[q + 1]
		if lam < 0 then lam = 0 end
		local old = r[K_LN]
		-- Limit the correction per pass, leaving the converged impulse
		-- and friction limit unchanged. Otherwise a buried tip can
		-- alternate between the full trial pressure and none at all.
		if r.rimFeedback then lam = old + (lam - old) / r.rimFeedback end
		r[K_LN] = lam
		if lam > r[K_LNMAX] then r[K_LNMAX] = lam end
		local d = lam - old
		if d ~= 0 then
			if d > dm then dm = d elseif -d > dm then dm = -d end
			avx, avy, avz = avx + ima * d * nx, avy + ima * d * ny, avz + ima * d * nz
			awx, awy, awz = awx + d * r[K_WANX], awy + d * r[K_WANY], awz + d * r[K_WANZ]
			if b then
				bvx, bvy, bvz = bvx - imb * d * nx, bvy - imb * d * ny, bvz - imb * d * nz
				bwx, bwy, bwz = bwx - d * r[K_WBNX], bwy - d * r[K_WBNY], bwz - d * r[K_WBNZ]
			end
		end
	end
	-- A block on the pitch gets one friction disk per loaded point.
	-- Use the same slip snapshot for every point (a Jacobi pass).
	-- Share the correction by normal load. With weights w summing to
	-- one, the kinetic cost of the combined velocity change is bounded
	-- by the sum of individual costs divided by w (Cauchy-Schwarz).
	-- Scaling slip by w gives that local step without dividing by a
	-- grazing load. Friction at the corners already accounts for twist.
	if kind == 1 and a.sideRadius then
		local total = 0
		for i = 1, n do total = total + REC[h[K_G1 + i - 1]][K_LN] end
		local vx, vy, wx, wy, wz = avx, avy, awx, awy, awz
		for q = 0, n - 1 do
			local r = REC[h[K_G1 + q]]
			local o1, o2 = r[K_LT1], r[K_LT2]
			local lam = r[K_LN]
			local l1, l2 = 0, 0
			if lam > 0 then
				local v1 = vx + wy * r[K_A1Y] + wz * r[K_A1Z]
				local v2 = vy + wx * r[K_A2X] + wz * r[K_A2Z]
				local cross = r[K_A1Y] * r[K_WA2Y] + r[K_A1Z] * r[K_WA2Z]
				local share = lam / total
				l1, l2 = friction.disk(1 / r[K_MT1], 1 / r[K_MT2], cross, o1, o2,
					v1 * share, v2 * share, r[K_MU] * lam)
			end
			r[K_LT1], r[K_LT2] = l1, l2
			local d1, d2 = l1 - o1, l2 - o2
			if d1 ~= 0 or d2 ~= 0 then
				dm = DRAG.tangentChange(dm, d1, d2)
				avx, avy = avx + ima * d1, avy + ima * d2
				awx = awx + d1 * r[K_WA1X] + d2 * r[K_WA2X]
				awy = awy + d1 * r[K_WA1Y] + d2 * r[K_WA2Y]
				awz = awz + d1 * r[K_WA1Z] + d2 * r[K_WA2Z]
			end
		end
		a.vx, a.vy, a.vz, a.wx, a.wy, a.wz = avx, avy, avz, awx, awy, awz
		return dm
	end
	-- The same simultaneous friction update for two blocks. Solve
	-- the normal loads together above, then use each point's own
	-- tangent plane and both bodies' incoming motion. Applying the
	-- first endpoint's friction before reading the other endpoint
	-- gives even a symmetric edge strike a sideways kick.
	if b and a.sideRadius and b.sideRadius then
		local total = 0
		for q = 0, n - 1 do total = total + REC[h[K_G1 + q]][K_LN] end
		local vx, vy, vz = avx-bvx, avy-bvy, avz-bvz
		local x, y, z, u, v, w = awx, awy, awz, bwx, bwy, bwz
		for q = 0, n - 1 do
			local r = REC[h[K_G1 + q]]
			local n1, n2, n3 = r[K_T1X], r[K_T1Y], r[K_T1Z]
			local m1, m2, m3 = r[K_T2X], r[K_T2Y], r[K_T2Z]
			local o1, o2 = r[K_LT1], r[K_LT2]
			local l1, l2 = 0, 0
			local lam = r[K_LN]
			if lam > 0 then
				local v1 = vx*n1 + vy*n2 + vz*n3
					+ x*r[K_A1X] + y*r[K_A1Y] + z*r[K_A1Z]
					- u*r[K_B1X] - v*r[K_B1Y] - w*r[K_B1Z]
				local v2 = vx*m1 + vy*m2 + vz*m3
					+ x*r[K_A2X] + y*r[K_A2Y] + z*r[K_A2Z]
					- u*r[K_B2X] - v*r[K_B2Y] - w*r[K_B2Z]
				local share = lam/total
				l1, l2 = friction.point(r, lam, o1, o2, v1*share, v2*share)
			end
			r[K_LT1], r[K_LT2] = l1, l2
			local d1, d2 = l1-o1, l2-o2
			if d1 ~= 0 or d2 ~= 0 then
				-- Use the norm so rotating the tangent basis cannot change the stopping pass.
				dm = max(dm, sqrt(d1*d1 + d2*d2))
				local dx, dy, dz = d1*n1+d2*m1, d1*n2+d2*m2, d1*n3+d2*m3
				avx, avy, avz = avx+ima*dx, avy+ima*dy, avz+ima*dz
				bvx, bvy, bvz = bvx-imb*dx, bvy-imb*dy, bvz-imb*dz
				awx = awx+d1*r[K_WA1X]+d2*r[K_WA2X]
				awy = awy+d1*r[K_WA1Y]+d2*r[K_WA2Y]
				awz = awz+d1*r[K_WA1Z]+d2*r[K_WA2Z]
				bwx = bwx-d1*r[K_WB1X]-d2*r[K_WB2X]
				bwy = bwy-d1*r[K_WB1Y]-d2*r[K_WB2Y]
				bwz = bwz-d1*r[K_WB1Z]-d2*r[K_WB2Z]
			end
		end
		a.vx, a.vy, a.vz, a.wx, a.wy, a.wz = avx, avy, avz, awx, awy, awz
		b.vx, b.vy, b.vz, b.wx, b.wy, b.wz = bvx, bvy, bvz, bwx, bwy, bwz
		return dm
	end
	local fa, fb = a, b
	if world.tune.contactFrame > 0 then fa, fb = a.manifoldFrame, b and b.manifoldFrame end
	-- the centre of pressure, the push, its friction coefficient and the friction so far
	local S, cx, cy, cz, mu, L1o, L2o, sc = 0, 0, 0, 0, 0, 0, 0, 0
	for q = 0, n - 1 do
		local r = REC[h[K_G1 + q]]
		local lam = r[K_LN]
		S = S + lam
		cx, cy, cz = cx + lam * r[K_PX], cy + lam * r[K_PY], cz + lam * r[K_PZ]
		sc = sc + lam * r[K_PS]
		mu = mu + lam * r[K_MU]
		L1o, L2o = L1o + r[K_LT1], L2o + r[K_LT2]
	end
	local nx, ny, nz = h[K_NX], h[K_NY], h[K_NZ]
	local t1x, t1y, t1z, t2x, t2y, t2z = h[K_T1X], h[K_T1Y], h[K_T1Z], h[K_T2X], h[K_T2Y], h[K_T2Z]
	local L1, L2, T = 0, 0, 0
	local wnx, wny, wnz, vnx, vny, vnz = 0, 0, 0, 0, 0, 0   -- I^-1 n of a and of b
	if S > 0 then
		cx, cy, cz, mu, sc = cx / S, cy / S, cz / S, mu / S, sc / S
		local rax, ray, raz = cx - fa.x, cy - fa.y, cz - fa.z
		-- the slip at the centre
		local dvx = avx + awy * raz - awz * ray
		local dvy = avy + awz * rax - awx * raz
		local dvz = avz + awx * ray - awy * rax
		local rbx, rby, rbz = 0, 0, 0
		if b then
			-- B's arm reaches B's own surface, sep along -n from the point on A, as the
			-- records' own (world.step's prepare): the pushes' mean gap at the centre
			rbx, rby, rbz = cx - nx * sc - fb.x, cy - ny * sc - fb.y, cz - nz * sc - fb.z
			dvx = dvx - (bvx + bwy * rbz - bwz * rby)
			dvy = dvy - (bvy + bwz * rbx - bwx * rbz)
			dvz = dvz - (bvz + bwx * rby - bwy * rbx)
		end
		local v1 = dvx * t1x + dvy * t1y + dvz * t1z
		local v2 = dvx * t2x + dvy * t2y + dvz * t2z
		-- the effective mass along each tangent at the centre
		local i11, i12, i13, i22, i23, i33 = fa.i11, fa.i12, fa.i13, fa.i22, fa.i23, fa.i33
		local jx, jy, jz = ray * t1z - raz * t1y, raz * t1x - rax * t1z, rax * t1y - ray * t1x
		local joint = world.tune.pairDisk > 0
		local x1,y1,z1 = jx,jy,jz
		local k1 = ima + jx * (i11 * jx + i12 * jy + i13 * jz) + jy * (i12 * jx + i22 * jy + i23 * jz)
			+ jz * (i13 * jx + i23 * jy + i33 * jz)
		jx, jy, jz = ray * t2z - raz * t2y, raz * t2x - rax * t2z, rax * t2y - ray * t2x
		local cross = joint and friction.crossMass(fa,x1,y1,z1,jx,jy,jz) or 0
		local k2 = ima + jx * (i11 * jx + i12 * jy + i13 * jz) + jy * (i12 * jx + i22 * jy + i23 * jz)
			+ jz * (i13 * jx + i23 * jy + i33 * jz)
		wnx, wny, wnz = i11 * nx + i12 * ny + i13 * nz, i12 * nx + i22 * ny + i23 * nz, i13 * nx + i23 * ny + i33 * nz
		local kt = nx * wnx + ny * wny + nz * wnz
		local tw = awx * nx + awy * ny + awz * nz
		if b then
			local j11, j12, j13, j22, j23, j33 = fb.i11, fb.i12, fb.i13, fb.i22, fb.i23, fb.i33
			jx, jy, jz = rby * t1z - rbz * t1y, rbz * t1x - rbx * t1z, rbx * t1y - rby * t1x
			x1,y1,z1 = jx,jy,jz
			k1 = k1 + imb + jx * (j11 * jx + j12 * jy + j13 * jz) + jy * (j12 * jx + j22 * jy + j23 * jz)
				+ jz * (j13 * jx + j23 * jy + j33 * jz)
			jx, jy, jz = rby * t2z - rbz * t2y, rbz * t2x - rbx * t2z, rbx * t2y - rby * t2x
			if joint then cross = cross + friction.crossMass(fb,x1,y1,z1,jx,jy,jz) end
			k2 = k2 + imb + jx * (j11 * jx + j12 * jy + j13 * jz) + jy * (j12 * jx + j22 * jy + j23 * jz)
				+ jz * (j13 * jx + j23 * jy + j33 * jz)
			vnx, vny, vnz = j11 * nx + j12 * ny + j13 * nz, j12 * nx + j22 * ny + j23 * nz, j13 * nx + j23 * ny + j33 * nz
			kt = kt + nx * vnx + ny * vny + nz * vnz
			tw = tw - (bwx * nx + bwy * ny + bwz * nz)
		end
		if joint then
			L1,L2 = friction.disk(k1,k2,cross,L1o,L2o,v1,v2,mu*S)
		else
			L1, L2 = L1o - v1 / k1, L2o - v2 / k2
			local cap = mu * S
			local m2 = L1 * L1 + L2 * L2
			if m2 > cap * cap then
				local s = cap / sqrt(m2)
				L1, L2 = L1 * s, L2 * s
			end
		end
		-- the twist: the points' mean distance from the centre is the friction's lever
		local lever = 0
		for q = 0, n - 1 do
			local r = REC[h[K_G1 + q]]
			local ex, ey, ez = r[K_PX] - cx, r[K_PY] - cy, r[K_PZ] - cz
			lever = lever + r[K_LN] * sqrt(ex * ex + ey * ey + ez * ez)
		end
		lever = lever / S
		if kt > 0 then
			T = h[K_TW] - tw / kt
			local tcap = mu * S * lever
			if T > tcap then T = tcap elseif T < -tcap then T = -tcap end
		end
	elseif h[K_TW] ~= 0 then
		local i11, i12, i13, i22, i23, i33 = fa.i11, fa.i12, fa.i13, fa.i22, fa.i23, fa.i33
		wnx, wny, wnz = i11 * nx + i12 * ny + i13 * nz, i12 * nx + i22 * ny + i23 * nz, i13 * nx + i23 * ny + i33 * nz
		if b then
			local j11, j12, j13, j22, j23, j33 = fb.i11, fb.i12, fb.i13, fb.i22, fb.i23, fb.i33
			vnx, vny, vnz = j11 * nx + j12 * ny + j13 * nz, j12 * nx + j22 * ny + j23 * nz, j13 * nx + j23 * ny + j33 * nz
		end
	end
	-- the friction kept on each record in proportion to its push, applied at its point
	for q = 0, n - 1 do
		local r = REC[h[K_G1 + q]]
		local share = (S > 0) and (r[K_LN] / S) or 0
		local l1, l2 = L1 * share, L2 * share
		local d1, d2 = l1 - r[K_LT1], l2 - r[K_LT2]
		r[K_LT1], r[K_LT2] = l1, l2
		if d1 ~= 0 or d2 ~= 0 then
			dm = DRAG.tangentChange(dm, d1, d2)
			local px, py, pz = d1 * t1x + d2 * t2x, d1 * t1y + d2 * t2y, d1 * t1z + d2 * t2z
			avx, avy, avz = avx + ima * px, avy + ima * py, avz + ima * pz
			awx = awx + d1 * r[K_WA1X] + d2 * r[K_WA2X]
			awy = awy + d1 * r[K_WA1Y] + d2 * r[K_WA2Y]
			awz = awz + d1 * r[K_WA1Z] + d2 * r[K_WA2Z]
			if b then
				bvx, bvy, bvz = bvx - imb * px, bvy - imb * py, bvz - imb * pz
				bwx = bwx - d1 * r[K_WB1X] - d2 * r[K_WB2X]
				bwy = bwy - d1 * r[K_WB1Y] - d2 * r[K_WB2Y]
				bwz = bwz - d1 * r[K_WB1Z] - d2 * r[K_WB2Z]
			end
		end
	end
	local dT = T - h[K_TW]
	if dT ~= 0 then
		h[K_TW] = T
		if dT > dm then dm = dT elseif -dT > dm then dm = -dT end
		awx, awy, awz = awx + dT * wnx, awy + dT * wny, awz + dT * wnz
		if b then bwx, bwy, bwz = bwx - dT * vnx, bwy - dT * vny, bwz - dT * vnz end
	end
	a.vx, a.vy, a.vz, a.wx, a.wy, a.wz = avx, avy, avz, awx, awy, awz
	if b then b.vx, b.vy, b.vz, b.wx, b.wy, b.wz = bvx, bvy, bvz, bwx, bwy, bwz end
	return dm
end

-- Holding the current normal pressure fixed, minimize the contact's kinetic
-- energy over the circular Coulomb disk. In the unconstrained case both
-- tangential velocities vanish. When sliding, (K + t I) p = u, |p| = cap.
-- K is the complete symmetric 2x2 inverse effective mass in the plane.
-- The previous impulse o is already in v, hence u = K o - v.
function friction.disk(k1, k2, c, o1, o2, v1, v2, cap)
	if cap <= 0 then return 0, 0 end
	local u = k1 * o1 + c * o2 - v1
	local v = k2 * o2 + c * o1 - v2
	local d = k1*k2 - c*c
	local x,y = (k2*u-c*v)/d, (k1*v-c*u)/d
	local n2 = x*x+y*y
	if n2 <= cap*cap then return x,y end
	-- Solve for p/cap on a unit disk. Keep the normal multiplier in
	-- velocity units so that a tiny (grazing) load does not overflow.
	k1, k2, c = k1 * cap, k2 * cap, c * cap
	-- Bound the secular root from below by the largest eigenvalue,
	-- then use Newton on the reciprocal norm (monotone, concave).
	local t = max(0,sqrt(u*u+v*v) - 0.5*(k1+k2+sqrt((k1-k2)*(k1-k2)+4*c*c)))
	for _ = 1, 7 do
		local a,b = k1+t,k2+t
		d = a*b - c*c
		x,y = (b*u-c*v)/d,(a*v-c*u)/d
		n2 = x*x+y*y
		local n = sqrt(n2)
		if n <= (1+1e-9) then break end
		t = t + (n - 1) * n2 * d / (b*x*x - 2*c*x*y + a*y*y)
	end
	local s = cap/sqrt(n2)
	return x*s,y*s
end

-- A previously unloaded point can enter a two-cycle: its new
-- friction alone unloads the point next pass, so friction disappears
-- too and the original load returns. The target normal speed then lies
-- between zero impulse and the trial load with its own friction.
local function groundLoad(r, lam, v1, v2, cross, l1, l2)
	local ax, ay = r[K_ANX], r[K_ANY]
	local cx = ax * r[K_WA1X] + ay * r[K_WA1Y]
	local cy = ax * r[K_WA2X] + ay * r[K_WA2Y]
	local kn = 1 / r[K_MN]
	if cx * l1 + cy * l2 < kn * lam then return lam, l1, l2 end
	local lo, hi = 0, lam
	local k1, k2, mu = 1 / r[K_MT1], 1 / r[K_MT2], r[K_MU]
	local n
	for _ = 1, 48 do
		n = (lo + hi) * 0.5
		local d = n - lam
		l1, l2 = friction.disk(k1, k2, cross, 0, 0, v1 + cx * d, v2 + cy * d, mu * n)
		local gap = kn * d + cx * l1 + cy * l2
		if abs(gap) < 1e-12 then break end
		if gap > 0 then hi = n else lo = n end
	end
	return n, l1, l2
end

-- A resisting couple changes the velocity of the corner supplying its
-- pressure. Applying it after the solve can turn sticking into a skid
-- and add a second rebound. Revise it alongside the normal and friction
-- impulses instead. Each loaded corner contributes lever * normal impulse.
function DRAG.solveDig(h, a, n)
	local limit = 0
	if n > 0 then
		for q = 0, n - 1 do
			local r = REC[h[K_G1 + q]]
			limit = limit + r[K_LN] * max(a.dig, r[K_DIG])
		end
	else
		limit = h[K_LN] * max(a.dig, h[K_DIG])
	end
	-- Remove the previous trial correction first. In the fixed impact
	-- frame a square block has one transverse inertia and one axial.
	-- Project the angular impulse that would stop each part onto its
	-- allowed disk or interval. Zero pressure removes the trial entirely.
	local wx, wy, wz = a.wx - h.dwx, a.wy - h.dwy, a.wz - h.dwz
	local x, y, z = 0, 0, 0
	if limit > 0 then
		local u, v, w = h.axisX, h.axisY, h.axisZ
		local spin = u*wx + v*wy + w*wz
		local px, py, pz = wx - u*spin, wy - v*spin, wz - w*spin
		local mag = sqrt(px*px + py*py + pz*pz)
		local f = mag > 0 and min(1, limit * a.iIx / mag) or 0
		local cap = limit * world.tune.kubbSpinHold * a.iIz
		local axial = min(cap, max(-cap, spin))
		x, y, z = -f*px - axial*u, -f*py - axial*v, -f*pz - axial*w
	end
	-- Express the change as an impulse at the bounding radius for
	-- comparison with the other constraints' convergence tolerance.
	local dx, dy, dz = x-h.dwx, y-h.dwy, z-h.dwz
	local dm = sqrt(dx*dx + dy*dy + dz*dz) * a.Ix / a.radius
	a.wx, a.wy, a.wz = wx + x, wy + y, wz + z
	h.dwx, h.dwy, h.dwz = x, y, z
	return dm
end

-- A fixed partner contributes no angular response. For a moving pair
-- the two sign reversals on the second body cancel in this product.
function friction.point(r,lam,o1,o2,v1,v2)
	local cross = r[K_A1X]*r[K_WA2X] + r[K_A1Y]*r[K_WA2Y] + r[K_A1Z]*r[K_WA2Z]
	if r[K_KIND] == 2 then
		cross = cross + r[K_B1X]*r[K_WB2X] + r[K_B1Y]*r[K_WB2Y] + r[K_B1Z]*r[K_WB2Z]
	end
	return friction.disk(1/r[K_MT1],1/r[K_MT2],cross,o1,o2,v1,v2,r[K_MU]*lam)
end

local function solve(tk, list, n)
	local dm = 0
	for i = 1, n do
		local r = list[i]
		local gn = MANIFOLDS and r[K_GN] or 0
		if gn ~= 0 then
			if gn > 0 then
				local d = solveManifold(tk, r)
				if d > dm then dm = d end
				if r[K_KIND] == 1 and r.solveDig then dm = max(dm, DRAG.solveDig(r, r[K_A], gn)) end
			end
			goto continue
		end
		do
		local a, kind = r[K_A], r[K_KIND]
		local ima = a.im
		local avx, avy, avz, awx, awy, awz = a.vx, a.vy, a.vz, a.wx, a.wy, a.wz
		if kind == 1 then
			-- the ground: n = +z, t1 = +x, t2 = +y
			local anx, any = r[K_ANX], r[K_ANY]
			local vn = avz + awx * anx + awy * any
			local old = r[K_LN]
			if AT_ON and tk == K_BIAS then
				-- (tune.atTouch) the approach met with this contact's own push taken out,
				-- while that push is still small (a resting weight): a blow inside this
				-- step that drives the piece into the ground
				local own = old / r[K_MN]
				if own <= RS_IN then
					local u = vn - own
					if u < r[K_U] then r[K_U] = u end
				end
			end
			local lam = old - r[K_MN] * (vn - r[tk])
			if lam < 0 then lam = 0 end
			local d = lam - old
			if d ~= 0 then
				avz = avz + ima * d
				awx, awy, awz = awx + d * r[K_WANX], awy + d * r[K_WANY], awz + d * r[K_WANZ]
			end
			local a1y, a1z, a2x, a2z = r[K_A1Y], r[K_A1Z], r[K_A2X], r[K_A2Z]
			local v1 = avx + awy * a1y + awz * a1z
			local v2 = avy + awx * a2x + awz * a2z
			local o1, o2 = r[K_LT1], r[K_LT2]
			local l1, l2
			if world.tune.groundDisk > 0 and a.shape == 1 then
				local cross = a1y * r[K_WA2Y] + a1z * r[K_WA2Z]
				l1, l2 = friction.disk(1 / r[K_MT1], 1 / r[K_MT2], cross, o1, o2, v1, v2, r[K_MU] * lam)
				if old == 0 and lam > 0 and o1 == 0 and o2 == 0 then
					local prior = lam
					lam, l1, l2 = groundLoad(r, lam, v1, v2, cross, l1, l2)
					if lam ~= prior then
						local dl = lam - prior
						avz = avz + ima * dl
						awx, awy, awz = awx + dl * r[K_WANX], awy + dl * r[K_WANY], awz + dl * r[K_WANZ]
					end
				end
			else
				l1, l2 = o1 - r[K_MT1] * v1, o2 - r[K_MT2] * v2
				local cap = r[K_MU] * lam
				local m2 = l1 * l1 + l2 * l2
				if m2 > cap * cap then
					local s = (m2 > 0) and (cap / sqrt(m2)) or 0
					l1, l2 = l1 * s, l2 * s
				end
			end
			d = lam - old
			if d > dm then dm = d elseif -d > dm then dm = -d end
			r[K_LN] = lam
			if lam > r[K_LNMAX] then r[K_LNMAX] = lam end
			r[K_LT1], r[K_LT2] = l1, l2
			local d1, d2 = l1 - o1, l2 - o2
			if d1 ~= 0 or d2 ~= 0 then
				dm = DRAG.tangentChange(dm, d1, d2)
				avx, avy = avx + ima * d1, avy + ima * d2
				awx = awx + d1 * r[K_WA1X] + d2 * r[K_WA2X]
				awy = awy + d1 * r[K_WA1Y] + d2 * r[K_WA2Y]
				awz = awz + d1 * r[K_WA1Z] + d2 * r[K_WA2Z]
			end
			a.vx, a.vy, a.vz, a.wx, a.wy, a.wz = avx, avy, avz, awx, awy, awz
			if r.solveDig then dm = max(dm, DRAG.solveDig(r, a, 0)) end
		elseif kind >= 3 then
			-- B asleep or static, or a landing on a tilted patch (4): nothing
			-- moves on the other side
			local nx, ny, nz = r[K_NX], r[K_NY], r[K_NZ]
			local vn = avx * nx + avy * ny + avz * nz
				+ awx * r[K_ANX] + awy * r[K_ANY] + awz * r[K_ANZ]
			local old = r[K_LN]
			local lam = old - r[K_MN] * (vn - r[tk])
			if lam < 0 then lam = 0 end
			r[K_LN] = lam
			if lam > r[K_LNMAX] then r[K_LNMAX] = lam end
			local d = lam - old
			if d ~= 0 then
				if d > dm then dm = d elseif -d > dm then dm = -d end
				avx, avy, avz = avx + ima * d * nx, avy + ima * d * ny, avz + ima * d * nz
				awx, awy, awz = awx + d * r[K_WANX], awy + d * r[K_WANY], awz + d * r[K_WANZ]
			end
			local t1x, t1y, t1z, t2x, t2y, t2z = r[K_T1X], r[K_T1Y], r[K_T1Z], r[K_T2X], r[K_T2Y], r[K_T2Z]
			local v1 = avx * t1x + avy * t1y + avz * t1z
				+ awx * r[K_A1X] + awy * r[K_A1Y] + awz * r[K_A1Z]
			local v2 = avx * t2x + avy * t2y + avz * t2z
				+ awx * r[K_A2X] + awy * r[K_A2Y] + awz * r[K_A2Z]
			local o1, o2 = r[K_LT1], r[K_LT2]
			local l1, l2
			if world.tune.pairDisk > 0 then
				l1,l2 = friction.point(r,lam,o1,o2,v1,v2)
			else
				l1, l2 = o1 - r[K_MT1] * v1, o2 - r[K_MT2] * v2
				local cap = r[K_MU] * lam
				local m2 = l1 * l1 + l2 * l2
				if m2 > cap * cap then
					local s = (m2 > 0) and (cap / sqrt(m2)) or 0
					l1, l2 = l1 * s, l2 * s
				end
			end
			r[K_LT1], r[K_LT2] = l1, l2
			local d1, d2 = l1 - o1, l2 - o2
			if d1 ~= 0 or d2 ~= 0 then
				dm = DRAG.tangentChange(dm, d1, d2)
				local px, py, pz = d1 * t1x + d2 * t2x, d1 * t1y + d2 * t2y, d1 * t1z + d2 * t2z
				avx, avy, avz = avx + ima * px, avy + ima * py, avz + ima * pz
				awx = awx + d1 * r[K_WA1X] + d2 * r[K_WA2X]
				awy = awy + d1 * r[K_WA1Y] + d2 * r[K_WA2Y]
				awz = awz + d1 * r[K_WA1Z] + d2 * r[K_WA2Z]
			end
			a.vx, a.vy, a.vz, a.wx, a.wy, a.wz = avx, avy, avz, awx, awy, awz
		else
			-- two awake bodies
			local b = r[K_B]
			local imb = b.im
			local bvx, bvy, bvz, bwx, bwy, bwz = b.vx, b.vy, b.vz, b.wx, b.wy, b.wz
			local nx, ny, nz = r[K_NX], r[K_NY], r[K_NZ]
			local dvx, dvy, dvz = avx - bvx, avy - bvy, avz - bvz
			local vn = dvx * nx + dvy * ny + dvz * nz
				+ awx * r[K_ANX] + awy * r[K_ANY] + awz * r[K_ANZ]
				- bwx * r[K_BNX] - bwy * r[K_BNY] - bwz * r[K_BNZ]
			local old = r[K_LN]
			local lam = old - r[K_MN] * (vn - r[tk])
			if lam < 0 then lam = 0 end
			r[K_LN] = lam
			if lam > r[K_LNMAX] then r[K_LNMAX] = lam end
			local d = lam - old
			if d ~= 0 then
				if d > dm then dm = d elseif -d > dm then dm = -d end
				avx, avy, avz = avx + ima * d * nx, avy + ima * d * ny, avz + ima * d * nz
				awx, awy, awz = awx + d * r[K_WANX], awy + d * r[K_WANY], awz + d * r[K_WANZ]
				bvx, bvy, bvz = bvx - imb * d * nx, bvy - imb * d * ny, bvz - imb * d * nz
				bwx, bwy, bwz = bwx - d * r[K_WBNX], bwy - d * r[K_WBNY], bwz - d * r[K_WBNZ]
			end
			local t1x, t1y, t1z, t2x, t2y, t2z = r[K_T1X], r[K_T1Y], r[K_T1Z], r[K_T2X], r[K_T2Y], r[K_T2Z]
			dvx, dvy, dvz = avx - bvx, avy - bvy, avz - bvz
			local v1 = dvx * t1x + dvy * t1y + dvz * t1z
				+ awx * r[K_A1X] + awy * r[K_A1Y] + awz * r[K_A1Z]
				- bwx * r[K_B1X] - bwy * r[K_B1Y] - bwz * r[K_B1Z]
			local v2 = dvx * t2x + dvy * t2y + dvz * t2z
				+ awx * r[K_A2X] + awy * r[K_A2Y] + awz * r[K_A2Z]
				- bwx * r[K_B2X] - bwy * r[K_B2Y] - bwz * r[K_B2Z]
			local o1, o2 = r[K_LT1], r[K_LT2]
			local l1, l2
			if world.tune.pairDisk > 0 then
				l1,l2 = friction.point(r,lam,o1,o2,v1,v2)
			else
				l1, l2 = o1 - r[K_MT1] * v1, o2 - r[K_MT2] * v2
				local cap = r[K_MU] * lam
				local m2 = l1 * l1 + l2 * l2
				if m2 > cap * cap then
					local s = (m2 > 0) and (cap / sqrt(m2)) or 0
					l1, l2 = l1 * s, l2 * s
				end
			end
			r[K_LT1], r[K_LT2] = l1, l2
			local d1, d2 = l1 - o1, l2 - o2
			if d1 ~= 0 or d2 ~= 0 then
				dm = DRAG.tangentChange(dm, d1, d2)
				local px, py, pz = d1 * t1x + d2 * t2x, d1 * t1y + d2 * t2y, d1 * t1z + d2 * t2z
				avx, avy, avz = avx + ima * px, avy + ima * py, avz + ima * pz
				awx = awx + d1 * r[K_WA1X] + d2 * r[K_WA2X]
				awy = awy + d1 * r[K_WA1Y] + d2 * r[K_WA2Y]
				awz = awz + d1 * r[K_WA1Z] + d2 * r[K_WA2Z]
				bvx, bvy, bvz = bvx - imb * px, bvy - imb * py, bvz - imb * pz
				bwx = bwx - d1 * r[K_WB1X] - d2 * r[K_WB2X]
				bwy = bwy - d1 * r[K_WB1Y] - d2 * r[K_WB2Y]
				bwz = bwz - d1 * r[K_WB1Z] - d2 * r[K_WB2Z]
			end
			a.vx, a.vy, a.vz, a.wx, a.wy, a.wz = avx, avy, avz, awx, awy, awz
			b.vx, b.vy, b.vz, b.wx, b.wy, b.wz = bvx, bvy, bvz, bwx, bwy, bwz
		end
		end
		::continue::
	end
	return dm
end

-- Carry each push to the ground and back before integrating motion.
-- Slop limits position correction, not the velocity a contact can
-- still have. A row can still be closing when every gap is within
-- slop. Keep each connected set in contact order with its own stopping
-- test so a second impact elsewhere cannot extend this one's solve.
local contactGroups = {}
function contactGroups.prepare(n)
	local groups = contactGroups
	for i = 1, n do
		local r = REC[i]
		r[K_A].solveGroup = 0
		if r[K_B] then r[K_B].solveGroup = 0 end
	end
	local count = 0
	for i = 1, n do
		local r = REC[i]
		local a = r[K_A]
		if a.solveGroup == 0 then
			count = count + 1
			if not groups[count] then groups[count] = {} end
			groups[count].n = 0
			a.solveGroup = count
			local grew = true
			while grew do
				grew = false
				for j = 1, n do
					local x, y = REC[j][K_A], REC[j][K_B]
					if y and x.solveGroup ~= y.solveGroup
						and (x.solveGroup == count or y.solveGroup == count) then
						x.solveGroup, y.solveGroup = count, count
						grew = true
					end
				end
			end
		end
	end
	for i = 1, n do
		local r = REC[i]
		local group = groups[r[K_A].solveGroup]
		group.n = group.n + 1
		group[group.n] = r
	end
	return count
end

-- Carry the push and remove it through the same chain before rebound.
-- Both passes use the row solver's impulse tolerance.
function contactGroups.solve(tk, count, least, t)
	local groups = contactGroups
	local limit = max(least, t.contactIterations)
	for i = 1, count do
		local group = groups[i]
		for pass = 1, limit do
			local change = solve(tk, group, group.n)
			if pass >= least and change < t.restitutionTol then break end
		end
	end
end

-- Is a box lying on a whole face? The face down is the one whose axis is
-- nearest vertical; it is flat when the corners of that face stand within
-- tol of each other (its tilt along each of its two sides, 2 h |r3j|).
-- Off a face it stands on an edge or a corner.
local SQH <const> = math.sqrt(0.5)
-- a1, a2, a3: the up direction's part along each of the box's axes (the rotation's third row).
local function flatOn(b, tol, a1, a2, a3)
	if b.bevel > 0 then
		-- (body.tune.bevel) an octagonal prism: on an end as a box is (its octagon's tilt
		-- within the box's), or on one of its eight sides: the one turned most down, flat when
		-- both its length (2 hz) and its width stand level within tol
		local hz2 = 2 * b.hz
		local m3 = a3 < 0 and -a3 or a3
		if m3 * m3 >= a1 * a1 + a2 * a2 then
			return 2 * b.hx * (a1 < 0 and -a1 or a1) <= tol and 2 * b.hy * (a2 < 0 and -a2 or a2) <= tol
		end
		if hz2 * m3 > tol then return false end
		local c = b.bevel
		-- the side faces' normals (x, y and the diagonals); its width across
		local best, w, tx, ty = -1, 0, 0, 0
		for k = 1, 4 do
			local nx, ny, wk
			if k == 1 then nx, ny, wk = 1, 0, 2 * (b.hy - c)
			elseif k == 2 then nx, ny, wk = 0, 1, 2 * (b.hx - c)
			elseif k == 3 then nx, ny, wk = SQH, SQH, 1.4142135623730951 * c
			else nx, ny, wk = SQH, -SQH, 1.4142135623730951 * c end
			local d = nx * a1 + ny * a2
			if d < 0 then d = -d end
			if d > best then best, w, tx, ty = d, wk, -ny, nx end
		end
		local across = tx * a1 + ty * a2
		if across < 0 then across = -across end
		return w * across <= tol
	end
	if a1 < 0 then a1 = -a1 end
	if a2 < 0 then a2 = -a2 end
	if a3 < 0 then a3 = -a3 end
	local r, e = b.sideRadius or 0, b.endRadius or 0
	local hx2, hy2, hz2 = 2 * (b.hx-r), 2 * (b.hy-r), 2 * (b.hz-e)
	if a3 >= a1 and a3 >= a2 then return hx2 * a1 <= tol and hy2 * a2 <= tol end
	if a1 >= a2 then return hy2 * a2 <= tol and hz2 * a3 <= tol end
	return hx2 * a1 <= tol and hz2 * a3 <= tol
end
local function boxFlat(b, tol) return flatOn(b, tol, b.r31, b.r32, b.r33) end
-- (tune.ground) On the pitch a box sleeps only when what holds it up carries it: three or
-- more of its ground contacts within the solver's positional resolution or carrying a
-- load, its centre of mass over a triangle of them. A face's tolerance (boxFlat) would let
-- a kubb balanced on the edge beside a chamfer sleep there (1.8.0 to 1.10.0 used this on
-- the height field; since 1.11.0 the pitch is the plane and keeps it).
local SUPX, SUPY = {}, {}
local function supported(b, nPair, slop)
	local k = 0
	for i = nPair + 1, C.n do
		if cA[i] == b and (b.gN[cSlot[i]] > 0 or cSep[i] <= slop) then
			k = k + 1
			SUPX[k], SUPY[k] = cPx[i], cPy[i]
		end
	end
	if k < 3 then return false end
	local x, y = b.x, b.y
	for i = 1, k - 2 do
		local ax, ay = SUPX[i] - x, SUPY[i] - y
		for j = i + 1, k - 1 do
			local bx, by = SUPX[j] - x, SUPY[j] - y
			local ab = ax * by - ay * bx
			for m = j + 1, k do
				local cx, cy = SUPX[m] - x, SUPY[m] - y
				local bc, ca = bx * cy - by * cx, cx * ay - cy * ax
				if (ab >= 0 and bc >= 0 and ca >= 0) or (ab <= 0 and bc <= 0 and ca <= 0) then
					-- (a triangle of no area holds nothing up)
					if ab ~= 0 or bc ~= 0 or ca ~= 0 then return true end
				end
			end
		end
	end
	return false
end
world.boxFlat = boxFlat

-- Rolling resistance: an angular impulse of lever * normal impulse against
-- the body's spin, never more than stops it.
local function rollResist(b, lever, impulse)
	local L = lever * impulse
	if L <= 0 then return end
	local wx, wy, wz = b.wx, b.wy, b.wz
	local w2 = wx * wx + wy * wy + wz * wz
	if w2 < 1e-12 then return end
	local wn = sqrt(w2)
	local ux, uy, uz = wx / wn, wy / wn, wz / wn
	local ix = b.i11 * ux + b.i12 * uy + b.i13 * uz
	local iy = b.i12 * ux + b.i22 * uy + b.i23 * uz
	local iz = b.i13 * ux + b.i23 * uy + b.i33 * uz
	-- angular impulse that stops the spin along u: wn / (u . I^-1 u)
	local stop = wn / (ux * ix + uy * iy + uz * iz)
	if L >= stop then
		b.wx, b.wy, b.wz = 0, 0, 0
	else
		b.wx, b.wy, b.wz = wx - L * ix, wy - L * iy, wz - L * iz
	end
end

-- ---------------------------------------------------------------------------
-- The step

local boxBox, capsuleBox, capsuleCapsule = collide.boxBox, collide.capsuleBox, collide.capsuleCapsule
local groundBox, groundCapsule = collide.groundBox, collide.groundCapsule
local groundStuff = tw.ground.stuff

-- The moment of touch (tune.atTouch, 1.5.0, built switched off; from the branch at-touch
-- of 0.18; docs/notes/physics.md "A glance at a top corner"). A fast baton's contacts
-- with a box are made at the step's start, up to a step's travel ahead of the touch
-- (speculative), so their point and normal are those of the closest features while the
-- baton is still centimetres away. For a face met square that is the touch's own; for a
-- glancing blow at a top edge or a corner it is not: the normal is tens of degrees too
-- far over, the kubb is pushed aside instead of down, and whether it falls depends on
-- where the 240 Hz step falls. So when the nearest contact is still open by more than the
-- margin and the pair closes on it faster than TOI_SPEED within the step, the pair is met
-- again at the moment of touch (both bodies moved on by their velocities, the baton's
-- axis by its turn), and those contacts are carried back to the step's start: each point
-- with the baton's motion, each gap grown by what its own normal closes in that time. No
-- table; one more narrow phase for the pair in the step before a fast touch.
local TOI_SPEED <const> = 2   -- m/s a point closes at, at least
local huge = math.huge
local function atTouch(A, B, before, margin, tmargin, dt)
	local n = C.n
	local best, bi = huge, 0
	for i = before + 1, n do
		if cSep[i] < best then best, bi = cSep[i], i end
	end
	if best <= tmargin then return end
	local nx, ny, nz = cNx[bi], cNy[bi], cNz[bi]
	local px, py, pz = cPx[bi], cPy[bi], cPz[bi]
	local rx, ry, rz = px - A.x, py - A.y, pz - A.z
	local avx, avy, avz, awx, awy, awz = A.vx, A.vy, A.vz, A.wx, A.wy, A.wz
	local bvx, bvy, bvz = 0, 0, 0
	local bAwake = B.awake
	if bAwake then bvx, bvy, bvz = B.vx, B.vy, B.vz end
	local vx = avx + awy * rz - awz * ry - bvx
	local vy = avy + awz * rx - awx * rz - bvy
	local vz = avz + awx * ry - awy * rx - bvz
	local closing = -(vx * nx + vy * ny + vz * nz)
	if closing < TOI_SPEED then return end
	local toi = best / closing
	if toi >= dt then return end
	-- the pair at the touch (the baton's axis turned by its spin: capsuleBox reads the
	-- axis, and a rim baton's frame only across it)
	local ax, ay, az, u1, u2, u3 = A.x, A.y, A.z, A.r13, A.r23, A.r33
	local bx, by, bz = B.x, B.y, B.z
	A.x, A.y, A.z = ax + avx * toi, ay + avy * toi, az + avz * toi
	local w1, w2, w3 = u1 + (awy * u3 - awz * u2) * toi, u2 + (awz * u1 - awx * u3) * toi, u3 + (awx * u2 - awy * u1) * toi
	local l = 1 / sqrt(w1 * w1 + w2 * w2 + w3 * w3)
	A.r13, A.r23, A.r33 = w1 * l, w2 * l, w3 * l
	if bAwake then B.x, B.y, B.z = bx + bvx * toi, by + bvy * toi, bz + bvz * toi end
	C.n = before
	capsuleBox(A, B, margin)
	local m = C.n
	A.x, A.y, A.z, A.r13, A.r23, A.r33 = ax, ay, az, u1, u2, u3
	if bAwake then B.x, B.y, B.z = bx, by, bz end
	if m == before then
		-- nothing at the touch after all (the estimate is a straight line): as made
		capsuleBox(A, B, margin)
		return
	end
	for i = before + 1, m do
		-- back to the step's start with the baton's point
		local qx, qy, qz = cPx[i], cPy[i], cPz[i]
		local sx, sy, sz = qx - A.x - avx * toi, qy - A.y - avy * toi, qz - A.z - avz * toi
		local pvx = avx + awy * sz - awz * sy
		local pvy = avy + awz * sx - awx * sz
		local pvz = avz + awx * sy - awy * sx
		cPx[i], cPy[i], cPz[i] = qx - pvx * toi, qy - pvy * toi, qz - pvz * toi
		local cnx, cny, cnz = cNx[i], cNy[i], cNz[i]
		cSep[i] = cSep[i] - ((pvx - bvx) * cnx + (pvy - bvy) * cny + (pvz - bvz) * cnz) * toi
	end
end

-- A baton turning fast against a box (tune.atTouch; docs/notes/physics-fuzz.md "Why
-- penetration reads 7%"): the contacts are made at the step's start, and a baton whose end
-- sweeps more than its own radius in the step (|w across the axis| hl dt > r, about 41
-- rad/s) brings points into the box that had no contact: rolling over a kubb's top front
-- edge it sank 10 to 26 mm and the push took ten steps to clear it. So the pair is also met
-- at the pose the step's turn and travel bring (as atTouch meets it at the touch), and each
-- contact found there that is not within SAME of one the step's start already has is
-- carried back to the start, its gap grown by what its normal closes over the step.
local SAME <const> = 0.01   -- m: a contact at the end this near one at the start is that one
local function atEnd(A, B, before, margin, dt)
	local wx, wy, wz = A.wx, A.wy, A.wz
	local u1, u2, u3 = A.r13, A.r23, A.r33
	local wu = wx * u1 + wy * u2 + wz * u3
	local cx, cy, cz = wx - wu * u1, wy - wu * u2, wz - wu * u3
	local sweep = A.hl * dt
	if (cx * cx + cy * cy + cz * cz) * sweep * sweep <= A.r * A.r then return end
	local n0 = C.n
	local ax, ay, az = A.x, A.y, A.z
	local avx, avy, avz = A.vx, A.vy, A.vz
	local bx, by, bz = B.x, B.y, B.z
	local bvx, bvy, bvz = 0, 0, 0
	local bAwake = B.awake
	if bAwake then bvx, bvy, bvz = B.vx, B.vy, B.vz end
	A.x, A.y, A.z = ax + avx * dt, ay + avy * dt, az + avz * dt
	local w1, w2, w3 = u1 + (wy * u3 - wz * u2) * dt, u2 + (wz * u1 - wx * u3) * dt, u3 + (wx * u2 - wy * u1) * dt
	local l = 1 / sqrt(w1 * w1 + w2 * w2 + w3 * w3)
	A.r13, A.r23, A.r33 = w1 * l, w2 * l, w3 * l
	if bAwake then B.x, B.y, B.z = bx + bvx * dt, by + bvy * dt, bz + bvz * dt end
	capsuleBox(A, B, margin)
	A.x, A.y, A.z, A.r13, A.r23, A.r33 = ax, ay, az, u1, u2, u3
	if bAwake then B.x, B.y, B.z = bx, by, bz end
	local j = n0
	for i = n0 + 1, C.n do
		-- back to the step's start with the baton's point
		local qx, qy, qz = cPx[i], cPy[i], cPz[i]
		local sx, sy, sz = qx - ax - avx * dt, qy - ay - avy * dt, qz - az - avz * dt
		local pvx = avx + wy * sz - wz * sy
		local pvy = avy + wz * sx - wx * sz
		local pvz = avz + wx * sy - wy * sx
		local px, py, pz = qx - pvx * dt, qy - pvy * dt, qz - pvz * dt
		local new = true
		for k = before + 1, n0 do
			local dx, dy, dz = cPx[k] - px, cPy[k] - py, cPz[k] - pz
			if dx * dx + dy * dy + dz * dz < SAME * SAME then new = false break end
		end
		if new then
			j = j + 1
			local nx, ny, nz = cNx[i], cNy[i], cNz[i]
			cA[j], cB[j], cSlot[j] = cA[i], cB[i], cSlot[i]
			cPx[j], cPy[j], cPz[j] = px, py, pz
			cNx[j], cNy[j], cNz[j] = nx, ny, nz
			cSep[j] = cSep[i] - ((pvx - bvx) * nx + (pvy - bvy) * ny + (pvz - bvz) * nz) * dt
		end
	end
	C.n = j
end

-- The bounding sphere of a long board covers much of the court. For a fixed
-- axis-aligned box, test the moving body's swept sphere against its actual
-- extent before admitting it to the island or running the narrow phase.
local function nearFixture(f, dx, dy, dz, reach)
	dx = max(0, abs(dx) - f.hx)
	dy = max(0, abs(dy) - f.hy)
	dz = max(0, abs(dz) - f.hz)
	return dx * dx + dy * dy + dz * dz < reach * reach
end

-- The lone flight. A step with exactly one body awake that is clear of the
-- ground and above everything else (its lowest point higher than the
-- highest point of every sleeping or static body, by more than the contact
-- margin the step could use) finds no contact: the full step would then only
-- apply gravity and the gyroscopic term, move and turn that body and do its
-- bookkeeping. loneStep does exactly that and nothing else, in the same
-- order with the same arithmetic, so results are bit-identical; it saves
-- every loop over the other bodies (a thrown baton spends about half its
-- steps like this). The test is conservative: it bounds the speeds after
-- the forces from above and keeps loneSlack (m) in hand for rounding.
world.loneFlight = true
local LONE_SLACK <const> = 0.001
local COS_END <const> = 0.866   -- legacy drag: within 30 degrees of upright is "on an end"

local function loneRefresh(w)
	local bodies = w.bodies
	local lone, count, top = false, 0, -1e9
	for i = 1, w.n do
		local b = bodies[i]
		if b.awake then
			count = count + 1
			lone = b
		else
			local h = b.z + (b.fixture and b.hz or b.radius)
			if h > top then top = h end
		end
	end
	w.lone = (count == 1) and lone or false
	w.loneTop = top
	w.loneEpoch = epoch
end

-- A dig is resistance at this patch of ground. Preserve it through
-- ordinary rocking, but leave it behind when a bounce clears the patch.
local function decayDig(b, t, dt, surf, impulse)
	if t.releaseDig > 0 and impulse <= 0 and body.lowestZ(b) > t.margin then
		b.dig = 0
	else
		b.dig = b.dig * exp(-dt / surf.digTime)
		if b.dig < 1e-5 then b.dig = 0 end
	end
end

-- One step of the lone body b, or false if it might touch something.
local function loneStep(w, b, t, P)
	local dt, g = t.dt, w.law and w.law.g or t.g
	local vx, vy, vz, wx, wy, wz = b.vx, b.vy, b.vz, b.wx, b.wy, b.wz
	local r = b.radius
	-- after the forces: |v| grows by at most g dt; the gyroscopic step turns
	-- the spin and changes its size by far less than half
	local avz = vz < 0 and -vz or vz
	local spin = sqrt(wx * wx + wy * wy + wz * wz) * 1.5 * r
	local low = b.z - r - t.margin - LONE_SLACK
	-- the ground: every point is above the ground contact margin
	if t.groundSub > 0 then avz = sqrt(vx * vx + vy * vy + vz * vz) end
	if low <= (avz + g * dt + spin) * dt then return false end
	-- the pairs: higher than every other body's bounding sphere by the reach
	if low - w.loneTop <= (sqrt(vx * vx + vy * vy + vz * vz) + g * dt + spin) * dt then return false end
	local pc, pt
	if P then pc = P.clock; pt = pc() end
	-- 1. forces
	w.awakeCount = 1
	b.vz = vz - g * dt
	if b == w.projectile and not w.firstContact then
		airDrag(w, b, dt)
	end
	-- the turn: a drill in flight takes the air's turn and the gyroscopic
	-- term in substeps as it moves (flightTurn); anything else here
	local drillTurn = b.aeroK and b == w.projectile and not w.firstContact
	local freeTurn = t.freeTurn > 0 and t.gyro and b.Ix == b.Iy and (not drillTurn or b.aeroK == 0)
	if not freeTurn and not drillTurn and t.gyro then gyro(b, dt) end
	b.groundImpulse = 0
	b.plough = 0   -- in the air: as the full step does for a body off the ground
	-- 2-4. no contacts
	C.n = 0
	w.contacts = 0
	nRec = 0
	-- 5. integrate (no contact: the trapezoid move, as world.step's stage 5)
	local h = 0.5 * dt
	moveFree(b, vx, vy, vz, h)
	if freeTurn then
		body.freeTurn(b, wx, wy, wz, dt)
	elseif drillTurn then
		flightTurn(w, b, dt, t.flightTurns, t.gyro)
	else
		local qw, qx, qy, qz = b.qw, b.qx, b.qy, b.qz
		wx, wy, wz = b.wx, b.wy, b.wz
		local dw = -(wx * qx + wy * qy + wz * qz)
		local dx = wx * qw + wy * qz - wz * qy
		local dy = wy * qw + wz * qx - wx * qz
		local dz = wz * qw + wx * qy - wy * qx
		qw, qx, qy, qz = qw + h * dw, qx + h * dx, qy + h * dy, qz + h * dz
		local qn = sqrt(qw * qw + qx * qx + qy * qy + qz * qz)
		if qn < 1e-12 then
			qw, qx, qy, qz = 1, 0, 0, 0
		else
			qn = 1 / qn
			qw, qx, qy, qz = qw * qn, qx * qn, qy * qn, qz * qn
		end
		b.qw, b.qx, b.qy, b.qz = qw, qx, qy, qz
		local xx, yy, zz = qx * qx, qy * qy, qz * qz
		local xy, xz, yz = qx * qy, qx * qz, qy * qz
		local xw, yw, zw = qw * qx, qw * qy, qw * qz
		local r11, r12, r13 = 1 - 2 * (yy + zz), 2 * (xy - zw), 2 * (xz + yw)
		local r21, r22, r23 = 2 * (xy + zw), 1 - 2 * (xx + zz), 2 * (yz - xw)
		local r31, r32, r33 = 2 * (xz - yw), 2 * (yz + xw), 1 - 2 * (xx + yy)
		b.r11, b.r12, b.r13, b.r21, b.r22, b.r23, b.r31, b.r32, b.r33 = r11, r12, r13, r21, r22, r23, r31, r32, r33
		local ia, ic, ie = b.iIx, b.iIy, b.iIz
		b.i11 = r11 * r11 * ia + r12 * r12 * ic + r13 * r13 * ie
		b.i12 = r11 * r21 * ia + r12 * r22 * ic + r13 * r23 * ie
		b.i13 = r11 * r31 * ia + r12 * r32 * ic + r13 * r33 * ie
		b.i22 = r21 * r21 * ia + r22 * r22 * ic + r23 * r23 * ie
		b.i23 = r21 * r31 * ia + r22 * r32 * ic + r23 * r33 * ie
		b.i33 = r31 * r31 * ia + r32 * r32 * ic + r33 * r33 * ie
	end
	-- 6-8. nothing to relax, bounce or store; the tail for b (no ground
	-- impulse: no rolling resistance, and it cannot fall asleep)
	w.time = w.time + dt
	w.steps = w.steps + 1
	w.loneStep = w.steps
	if b.dig > 0 then decayDig(b, t, dt, w.surface, 0) end
	local sinTopple = sin(rad(t.toppleDeg))
	local r33 = b.r33
	if b.shape == 1 and not b.toppled and r33 <= sinTopple and r33 >= -sinTopple then b.toppled = true; b.toppleT = w.time end
	local x, y = b.x, b.y
	local half, len, om = t.pitchHalfWidth, t.pitchLength, t.outMargin
	if x > half + om or x < -(half + om) or y < -om or y > len + om then b.leftPitch = true end
	b.sleepTime = 0
	if P then P.lone = P.lone + pc() - pt end
	return true
end

-- The search margin alone cannot wake a piece. Check the
-- same approach speed and gap used by the speculative normal constraint.
-- Both possible contact points have the same velocity along the normal.
local function reachesSleeper(b,first,dt)
	for k=first,C.n do
		local gap=cSep[k]
		if gap<=0 then return true end
		local x,y,z=cPx[k]-b.x,cPy[k]-b.y,cPz[k]-b.z
		local vx=b.vx+b.wy*z-b.wz*y
		local vy=b.vy+b.wz*x-b.wx*z
		local vz=b.vz+b.wx*y-b.wy*x
		local vn=vx*cNx[k]+vy*cNy[k]+vz*cNz[k]
		if cA[k]~=b then vn=-vn end
		if gap+vn*dt<=0 then return true end
	end
	return false
end

local function warmScale(factor, dt, previous, closing)
	-- A longer step may need more support, but even a slow closing
	-- contact can carry a transient squeeze from a neighbour. Let
	-- the solver find any extra load instead of multiplying the guess.
	if closing > 0 and dt > previous then return factor end
	return factor * dt / previous
end

-- Both a direct hit and a neighbour can wake a piece after the force
-- pass. A tentative contact may carry no pressure. In that case moveFree
-- needs this body's own velocity before gravity, just like an awake body.
local function wakeInStep(b, i, stamp, dt, g, cut)
	wake(b)
	rememberMotion(b, i)
	b.vz = b.vz - g * dt
	b.groundImpulse = 0
	b.wokeStep = stamp
	if ISL then
		b.inRun = stamp
		if SEL == 1 then b.isle, b.contactCut = ISLE, cut end
		b.runPrev, b.runNow = b.runNow or -2, stamp
		b.dtPrev, b.dtNow = b.dtNow or dt, dt
	end
	AW[i] = true
	local vx, vy, vz, wx, wy, wz = b.vx, b.vy, b.vz, b.wx, b.wy, b.wz
	SPD[i] = sqrt(vx * vx + vy * vy + vz * vz) + sqrt(wx * wx + wy * wy + wz * wz) * b.radius
end

-- The blades resist slip where the wood presses, including slip from spin.
-- Slowing the centre and the turn independently can apply the opposite
-- torque to the one a sliding foot should feel. As in the friction solve,
-- take one velocity snapshot and average the corrections by normal load.
-- Each point alone dissipates energy, so their convex combination does too.
function DRAG.apply(b, i, tex, rate, gi, dt, g)
	local sideTime = (1 - DRAG.ends[i]) * dt
	local amount = min(b.m, gi / (g * dt)) * sideTime
	local vx, vy, vz, wx, wy, wz = b.vx, b.vy, b.vz, b.wx, b.wy, b.wz
	local jx, jy, jz, dwx, dwy, dwz, path = 0, 0, 0, 0, 0, 0, 0
	for k = DRAG.first[i], DRAG.last[i] do
		local r = REC[k]
		local ln = r[K_LN]
		if ln > 0 then
			-- Use the contact arms from the impulse solve. K_A1 and
			-- K_A2 are arm x tangent, also the two angular Jacobians.
			local u = vx*r[K_T1X] + vy*r[K_T1Y] + vz*r[K_T1Z] + wx*r[K_A1X] + wy*r[K_A1Y] + wz*r[K_A1Z]
			local v = vx*r[K_T2X] + vy*r[K_T2Y] + vz*r[K_T2Z] + wx*r[K_A2X] + wy*r[K_A2Y] + wz*r[K_A2Z]
			local s2 = u*u + v*v
			if s2 > 1e-18 then
				local weight = ln / gi
				local f = rate
				if s2 < tex.gripSpeed * tex.gripSpeed then f = f + tex.grip end
				if tex.plough then
					local d = sqrt(s2) * sideTime
					path = path + weight * d
					f = f + tex.plough * (b.plough + d)
				end
				-- Cap at the impulse stopping slip along its own direction.
				-- This is a new force after integration, so apply the torque
				-- with the body's current inverse inertia.
				local tx = u*r[K_A1X] + v*r[K_A2X]
				local ty = u*r[K_A1Y] + v*r[K_A2Y]
				local tz = u*r[K_A1Z] + v*r[K_A2Z]
				local dx = b.i11*tx + b.i12*ty + b.i13*tz
				local dy = b.i12*tx + b.i22*ty + b.i23*tz
				local dz = b.i13*tx + b.i23*ty + b.i33*tz
				local stop = s2 / (b.im*s2 + tx*dx + ty*dy + tz*dz)
				local scale = weight * min(f * amount, stop)
				jx = jx - scale * (u*r[K_T1X] + v*r[K_T2X])
				jy = jy - scale * (u*r[K_T1Y] + v*r[K_T2Y])
				jz = jz - scale * (u*r[K_T1Z] + v*r[K_T2Z])
				dwx, dwy, dwz = dwx - scale*dx, dwy - scale*dy, dwz - scale*dz
			end
		end
	end
	b.plough = b.plough + path
	b.vx, b.vy, b.vz = vx + b.im*jx, vy + b.im*jy, vz + b.im*jz
	b.wx, b.wy, b.wz = wx + dwx, wy + dwy, wz + dwz
end

-- A sleeping piece or fixture can carry a load, as can a piece
-- pressing on the turf. Follow the upward impulse through *all* the
-- loaded pairs before any piece sleeps. Two neighbours pressing one
-- another in midair have no such root. Each pass either reaches at
-- least one more body or ends, independent of the contact order.
function DRAG.markSupports(stamp, m, nPair)
	local grew
	repeat
		grew = false
		for i = 1, m do
			local r = REC[i]
			if r[K_IDX] > nPair then break end
			if r[K_LN] > 0 then
				-- Net push on A, including friction on an inclined face.
				-- A discarded trial impulse cannot hold anything up.
				local z = r[K_LN]*r[K_NZ] + r[K_LT1]*r[K_T1Z] + r[K_LT2]*r[K_T2Z]
				local a, b = r[K_A], r[K_B]
				if z < 0 then a, b = b, a end
				if z ~= 0 and a and a.supportStep ~= stamp and a.groundImpulse == 0
					and (not b or b.groundImpulse > 0 or b.supportStep == stamp) then
					a.supportStep, grew = stamp, true
				end
			end
		end
	until not grew
end

-- Resolve the finite loading of a rounded block on yielding ground
-- inside the existing impulse solve. No extra force, persistent crater
-- or movement of the pitch plane. See docs/PIECES.md for the estimate.
--
-- Require an actual, loaded arrival in this step. At that instant a
-- second corner can still be above the plane. Estimate the compression
-- scale d from m_eff*v^2 = (k/yield)*d^2 at that point. Give it the
-- fraction max(0, 1-gap/d) of its full normal velocity change (1+e)*v.
-- This is a linear approximation to the loading phase. The coupled
-- pressure solve determines whether that corner actually carries load.
function DRAG.loadTurf(h, stiffness, rs, dt, pitch)
	local first = math.huge
	for q = 0, h[K_GN] - 1 do
		local r = REC[h[K_G1 + q]]
		if r.impact then first = min(first, max(0, cSep[r[K_IDX]] / -r[K_V0])) end
	end
	if first > dt then return end
	for q = 0, h[K_GN] - 1 do
		local r = REC[h[K_G1 + q]]
		local speed = -r[K_V0]
		if speed > rs then
			local idx = r[K_IDX]
			local gap = max(0, cSep[idx] - speed * first)
			local yield = pitch and h[K_A].gYf[cSlot[idx]] or 1
			local loss = gap * sqrt(stiffness / (r[K_MN] * yield))
			if loss < speed then
				-- Never permit penetration beyond the ordinary plane constraint.
				r[K_REST] = max(r[K_RELAX], r[K_E] * speed - (1 + r[K_E]) * loss)
			end
		end
	end
end

-- One run of the step's stages over the bodies SEL takes, for dt, stamped `stamp`
-- (world.step: the whole step, or with tune.islands a substep of the island or the rest).
local function run(w, t, dt, stamp, P, cut)
	local invDt = 1 / dt
	local surf = w.surface
	local stiffness = t.supportPatch > 0 and (surf.impactStiffness or 0) or 0
	local biteFade = 1 - dt / (surf.biteTime or 1)
	local PITCH, PATCHES = w.pitch, w.patches   -- (tune.ground) the pitch, and the view of its material or false
	local bodies, nb = w.bodies, w.n
	local pc, pt
	if P then pc = P.clock; pt = pc() end
	local g = w.law and w.law.g or t.g

	-- 1. forces
	local awakeCount = 0
	local useGyro = t.gyro
	local inAir = not w.firstContact
	if t.deadLanding > 0 and w.projectile and w.projectile.dead
		and (not ISL or (DEADOK and w.projectile.awake and (SEL == 0 or (w.projectile.isle == ISLE) == (SEL == 1)))) then
		-- the turf holds the caught kubb's nose like a socket: it keeps its spin until it
		-- has lain down, then the spin rolls it. (tune.islands: once a step, at the top of
		-- the first run that takes it, as without substeps)
		DEADOK = false
		local pj = w.projectile
		if w.time - pj.deadAt > t.deadHold then
			pj.dead = nil   -- held up (on another kubb): the turf lets go, the spin is the ground's to stop
		elseif -pj.r33 > t.deadFlat then
			-- its spin, and its fall forward about the level axis across it; no turn aside
			local ux, uy, uz = pj.r13, pj.r23, pj.r33
			local hl = sqrt(ux * ux + uy * uy)
			local px, py, fx, fy
			if hl > 0 then
				px, py, fx, fy = -uy / hl, ux / hl, ux / hl, uy / hl
			else
				-- its long axis exactly plumb: no level axis across it and no forward of its
				-- own, so its travel over the ground is the forward (or the pitch's +y)
				local hv = sqrt(pj.vx * pj.vx + pj.vy * pj.vy)
				if hv > 0 then fx, fy = pj.vx / hv, pj.vy / hv else fx, fy = 0, 1 end
				px, py = -fy, fx
			end
			local wp = pj.wx * px + pj.wy * py
			local k = pj.dead
			pj.wx, pj.wy, pj.wz = k * ux + wp * px, k * uy + wp * py, k * uz
			-- and no slide aside: the socket holds the nose, so the spin cannot drive it
			-- across like a wheel (on sand's grip it ran a metre)
			local vf = pj.vx * fx + pj.vy * fy
			pj.vx, pj.vy = vf * fx, vf * fy
		else
			-- lying: the spin it kept sets it rolling (deadRoll of it, with the sideways
			-- speed of a roll without slipping), and the ordinary physics rolls it on
			local k = pj.dead * t.deadRoll
			local ux, uy = pj.r13, pj.r23
			pj.wx, pj.wy, pj.wz = k * ux, k * uy, 0
			pj.vx, pj.vy, pj.vz = k * 0.035 * uy, -k * 0.035 * ux, 0
			pj.dead = nil
		end
	end
	if inAir and t.deadLanding > 0 and not surf.dustWork then
		-- the drilled kubb's spin about its long axis as it flies, for the catch (tune.deadLanding)
		local pj = w.projectile
		if pj and pj.aeroK then
			local wu = pj.wx * pj.r13 + pj.wy * pj.r23 + pj.wz * pj.r33
			pj.flySpin = wu
			pj.flyTurn = sqrt(max(0, pj.wx * pj.wx + pj.wy * pj.wy + pj.wz * pj.wz - wu * wu))
			-- how far its nose points off its travel over the ground (sine)
			local hv = sqrt(pj.vx * pj.vx + pj.vy * pj.vy)
			local hu = sqrt(pj.r13 * pj.r13 + pj.r23 * pj.r23)
			pj.flyYaw = (hv > 1e-6 and hu > 1e-6) and abs(pj.r13 * pj.vy - pj.r23 * pj.vx) / (hv * hu) or 1
		end
	end
	local proj = w.projectile
	for i = 1, nb do
		local b = bodies[i]
		local take = b.awake
		if ISL and take then
			-- (tune.islands) this run's bodies, and each one's runs (its warm starts' stamps)
			take = SEL == 0 or (b.isle == ISLE) == (SEL == 1)
			if cut then take = take and b.contactCut == cut end
			if take then
				b.inRun = stamp
				-- (never run yet: as the world's first step, where every ground slot's stamp, -1,
				-- is the step before; woken later, nothing to warm start, -2)
				b.runPrev, b.runNow = b.runNow or ((w.steps == 0) and -1 or -2), stamp
				b.dtPrev, b.dtNow = b.dtNow or dt, dt
			end
		end
		if take then
			awakeCount = awakeCount + 1
			rememberMotion(b, i)
			b.vz = b.vz - g * dt
			if inAir and b == proj then
				airDrag(w, b, dt)
			end
			-- a drill in flight takes the air's turn and the gyroscopic term
			-- in substeps as it moves (stage 5, flightTurn)
			if useGyro and not (inAir and b == proj and b.aeroK) then
				local wx, wy, wz = b.wx, b.wy, b.wz
				gyro(b, dt)
				if t.contactMomentum > 0 then
					b.gyroX, b.gyroY, b.gyroZ = b.wx-wx, b.wy-wy, b.wz-wz
				end
			end
			b.groundImpulse = 0
		end
	end
	w.awakeCount = awakeCount

	if P then local now = pc(); P.forces = P.forces + now - pt; pt = now end
	-- 2. contacts: pairs, then the ground
	C.n = 0
	-- per body: position, radius, awake and the speed bound of any of its
	-- points (for the speculative margin)
	local anyRim = false
	for i = 1, nb do
		local b = bodies[i]
		BX[i], BY[i], BZ[i], BR[i] = b.x, b.y, b.z, b.radius
		if b.rim > 0 then anyRim = true end
		local aw = b.awake
		if ISL then
			-- (tune.islands) an awake body another run takes is neither partner nor sleeper here
			local mine = aw and b.inRun == stamp
			EX[i] = aw and not mine
			aw = mine
		end
		AW[i] = aw
		if aw then
			local vx, vy, vz, wx, wy, wz = b.vx, b.vy, b.vz, b.wx, b.wy, b.wz
			SPD[i] = sqrt(vx * vx + vy * vy + vz * vz) + sqrt(wx * wx + wy * wy + wz * wz) * b.radius
		else
			SPD[i] = 0
		end
	end
	-- NXT[k]: the first awake body at k or after (nb + 1: none), so a
	-- sleeping body's pairs jump from one awake partner to the next
	local nxt = nb + 1
	for k = nb, 1, -1 do
		if AW[k] then nxt = k end
		NXT[k] = nxt
	end
	local tmargin = t.margin
	local wakeLin2, wakeAng2 = t.wakeLin * t.wakeLin, t.wakeAng * t.wakeAng
	local nWoke = 0
	for i = 1, nb do
		local sa = SPD[i]
		local ax, ay, az, ar = BX[i], BY[i], BZ[i], BR[i]
		local j = i + 1
		while j <= nb do
			if not AW[i] then j = NXT[j] end
			if j > nb then break end
			do
				local margin = tmargin + (sa + SPD[j]) * dt
				local dx, dy, dz = ax - BX[j], ay - BY[j], az - BZ[j]
				local reach = ar + BR[j] + margin
				if dx * dx + dy * dy + dz * dz < reach * reach and not (ISL and (EX[i] or EX[j]))
					and (not bodies[i].fixture or nearFixture(bodies[i], dx, dy, dz, BR[j] + margin))
					and (not bodies[j].fixture or nearFixture(bodies[j], dx, dy, dz, ar + margin)) then
					local a, b = bodies[i], bodies[j]
					local before = C.n
					if P then P.narrow = P.narrow + 1 end
					if a.shape == 1 then
						if b.shape == 1 then boxBox(a, b, margin)
						else
							capsuleBox(b, a, margin)
							if AT_ON and C.n > before then
								if SPD[j] > TOI_SPEED then atTouch(b, a, before, margin, tmargin, dt) end
								atEnd(b, a, before, margin, dt)
							end
						end
					else
						if b.shape == 1 then
							capsuleBox(a, b, margin)
							if AT_ON and C.n > before then
								if sa > TOI_SPEED then atTouch(a, b, before, margin, tmargin, dt) end
								atEnd(a, b, before, margin, dt)
							end
						else capsuleCapsule(a, b, margin) end
					end
					if C.n > before then
						-- Pieces carried from an earlier throw participate even in a slow
						-- nudge. Once disturbed, retain the sleep hysteresis for resting stacks.
						local o, s = nil, 0
						if not a.awake and not a.static then
							if not a.everAwake or b.vx * b.vx + b.vy * b.vy + b.vz * b.vz > wakeLin2
								or b.wx * b.wx + b.wy * b.wy + b.wz * b.wz > wakeAng2
								or b.wokeStep == stamp then o, s = a, i end
						elseif not b.awake and not b.static then
							if not b.everAwake or a.vx * a.vx + a.vy * a.vy + a.vz * a.vz > wakeLin2
								or a.wx * a.wx + a.wy * a.wy + a.wz * a.wz > wakeAng2
								or a.wokeStep == stamp then o, s = b, j end
						end
						-- A fresh row must also wait for an actual approach.
						-- Once reached, wake its neighbours in this same solve.
						if o and t.contactOnPressure > 0
							and a.wokeStep ~= stamp and b.wokeStep ~= stamp
							and not reachesSleeper(o==a and b or a,before+1,dt) then o=nil end
						if o then
							wakeInStep(o, s, stamp, dt, g, cut)
							for k = s, 1, -1 do
								if NXT[k] > s then NXT[k] = s else break end
							end
							nWoke = nWoke + 1
							WK[nWoke] = s
							WLO[nWoke] = (s == i) and j or s
							WT[s] = i * (nb + 1) + j
							WPOS[s] = nWoke
						end
					end
				end
			end
			j = j + 1
		end
	end
	-- A body woken this step wakes every sleeper it touches, and so on through
	-- the group (Jamie, 2026-11-15: a baton bounced off four field kubbs
	-- standing in a tight row). A sleeper is immovable to the solver, so a
	-- kubb woken by a blow and leaning on a sleeping neighbour stood braced
	-- against a wall for that step: the blow went into the wall and was gone,
	-- and the neighbour woke a step later to nothing. The loop above wakes
	-- the pairs it still comes to (wokeStep); these are the pairs it had
	-- already passed while both slept. Two bodies both woken this step, or a
	-- woken body and a stake, can also be a pair the loop passed while neither
	-- was awake (a baton wakes two kubbs that touch each other): their contact
	-- is made here too, once, so they do not sink into each other for a step
	-- (Codex on the web game's sync). WT is where the pair loop was when a
	-- body woke (past its end for one woken here): a pair it came to before
	-- both of those was skipped. WPOS is a body's place in the queue; the
	-- earlier of two woken bodies makes their contact. Nothing runs here in a
	-- step that wakes nobody.
	if nWoke > 0 then
		local q = 1
		while q <= nWoke do
			local s, lo = WK[q], WLO[q]
			local o = bodies[s]
			local ts = WT[s]
			for k = 1, nb do
				if k ~= s and ISL and EX[k] then
					-- (tune.islands) another run's body: nothing here
				elseif k ~= s and (AW[k] or bodies[k].static) then
					-- awake already, or a stake: only the contact, nobody wakes
					local c = bodies[k]
					local pt = (k < s) and (k * (nb + 1) + s) or (s * (nb + 1) + k)
					local skipped = ts > pt
					if skipped and not c.static then
						skipped = c.wokeStep == stamp and WT[k] > pt and WPOS[k] > q
					end
					if skipped then
						local margin = tmargin + (SPD[s] + SPD[k]) * dt
						local dx, dy, dz = BX[s] - BX[k], BY[s] - BY[k], BZ[s] - BZ[k]
						local reach = BR[s] + BR[k] + margin
						if dx * dx + dy * dy + dz * dz < reach * reach then
							local a, b = o, c
							if k < s then a, b = c, o end
							if P then P.narrow = P.narrow + 1 end
							if a.shape == 1 then
								if b.shape == 1 then boxBox(a, b, margin)
								else capsuleBox(b, a, margin) end
							else
								if b.shape == 1 then capsuleBox(a, b, margin)
								else capsuleCapsule(a, b, margin) end
							end
						end
					end
				elseif k ~= s and k < lo then
					local c = bodies[k]
					do
						local margin = tmargin + SPD[s] * dt
						local dx, dy, dz = BX[s] - BX[k], BY[s] - BY[k], BZ[s] - BZ[k]
						local reach = BR[s] + BR[k] + margin
						if dx * dx + dy * dy + dz * dz < reach * reach then
							local a, b = o, c
							if k < s then a, b = c, o end
							local before = C.n
							if P then P.narrow = P.narrow + 1 end
							if a.shape == 1 then
								if b.shape == 1 then boxBox(a, b, margin)
								else capsuleBox(b, a, margin) end
							else
								if b.shape == 1 then capsuleBox(a, b, margin)
								else capsuleCapsule(a, b, margin) end
							end
							if C.n > before then
								wakeInStep(c, k, stamp, dt, g, cut)
								nWoke = nWoke + 1
								WK[nWoke] = k
								WLO[nWoke] = nb + 1
								WT[k] = (nb + 1) * (nb + 1)
								WPOS[k] = nWoke
							end
						end
					end
				end
			end
			q = q + 1
		end
	end
	if P then local now = pc(); P.pairs = P.pairs + now - pt; pt = now end
	local nPair = C.n
	for i = 1, nb do
		local b = bodies[i]
		if b.awake and (not ISL or b.inRun == stamp) then
			-- Split the up vector parallel and perpendicular to the long axis.
			-- Their vertical components are r33² and 1-r33², the end and side
			-- shares. Use the contact pose, even if the body turns during the step.
			if t.supportDrag > 0 then DRAG.ends[i] = min(1, b.r33 * b.r33) end
			local nvz = -b.vz
			if nvz < 0 then nvz = 0 end
			local wx, wy, wz = b.wx, b.wy, b.wz
			local rimSpeed = sqrt(wx * wx + wy * wy + wz * wz) * b.radius
			local margin = tmargin + nvz * dt + rimSpeed * dt
			if b.sideRadius and stiffness > 0 then
				-- Include the whole potential patch even on a very short
				-- substep. The point mass is at most the body mass. The
				-- wider search cannot start a landing on its own.
				local approach = nvz + rimSpeed
				if approach > t.restitutionSpeed and body.lowestZ(b) <= approach * dt then
					local yield = PATCHES and 1 + surf.field.digVar or 1
					margin = max(margin, approach * (dt + sqrt(b.m * yield / stiffness)))
				end
			end
			-- Only the solve advances the rim's ground contact history.
			if b.shape == 1 then groundBox(b, margin) else groundCapsule(b, margin, true) end
		end
	end
	if P then local now = pc(); P.ground = P.ground + now - pt; pt = now end
	local n = C.n
	w.contacts = n

	-- 3. prepare: one record per contact with an awake body
	local slop, pushRate, maxPush = t.slop, t.pushRate, t.maxPush
	local warmF, pairMu, pairE = t.warm, t.pairMu, t.pairE
	local pressure = t.contactOnPressure > 0
	local warm = false
	local m = 0
	for i = 1, n do
		local a, b = cA[i], cB[i]
		local nx, ny, nz = cNx[i], cNy[i], cNz[i]
		if not a.awake then
			-- A is asleep: if B is awake, make B the dynamic side
			if b and b.awake then
				a, b = b, a
				nx, ny, nz = -nx, -ny, -nz
			else
				a = nil
			end
		end
		if a and b and not b.awake then b = false end
		if a then
			m = m + 1
			local r = REC[m]
			if not r then r = {}; REC[m] = r end
			r[K_A], r[K_B], r[K_IDX] = a, b, i
			if not pressure then
				a.cStep = stamp
				if b then b.cStep = stamp end
			end
			local px, py, pz = cPx[i], cPy[i], cPz[i]
			if cA[i].static and cA[i].rim > 0 then
				-- The pin supplied a point on its own surface. After
				-- swapping sides, take moments at the moving wood.
				local gap = cSep[i]
				px, py, pz = px + gap*nx, py + gap*ny, pz + gap*nz
				cPx[i], cPy[i], cPz[i] = px, py, pz
			end
			local ax, ay, az = a.x, a.y, a.z
			local rax, ray, raz = px - ax, py - ay, pz - az
			local ima = a.im
			local i11, i12, i13, i22, i23, i33 = a.i11, a.i12, a.i13, a.i22, a.i23, a.i33
			local avx, avy, avz, awx, awy, awz = a.vx, a.vy, a.vz, a.wx, a.wy, a.wz
			local sep = cSep[i]
			local bias, relax
			if sep > 0 then
				bias, relax = -sep * invDt, -sep * invDt
			elseif sep < -slop then
				bias = pushRate * (-sep - slop) * invDt
				if bias > maxPush then bias = maxPush end
				relax = 0
			else
				bias, relax = 0, 0
			end
			r[K_BIAS], r[K_RELAX] = bias, relax
			r[K_LT1], r[K_LT2] = 0, 0
			r[K_LNMAX] = 0
			if i > nPair then
				-- the ground: n = +z, t1 = +x, t2 = +y. (ra x d) and I^-1 (ra x d)
				-- with the zero terms left out.
				r[K_KIND] = 1
				r.solveDig = false
				r[K_NX], r[K_NY], r[K_NZ] = 0, 0, 1
				r[K_T1X], r[K_T1Y], r[K_T1Z], r[K_T2X], r[K_T2Y], r[K_T2Z] = 1, 0, 0, 0, 1, 0
				-- n: j = (ray, -rax, 0)
				local jx, jy = ray, -rax
				local wx, wy, wz = i11 * jx + i12 * jy, i12 * jx + i22 * jy, i13 * jx + i23 * jy
				r[K_ANX], r[K_ANY], r[K_ANZ], r[K_WANX], r[K_WANY], r[K_WANZ] = jx, jy, 0, wx, wy, wz
				local kn = ima + (jx * wx + jy * wy)
				-- t1: j = (0, raz, -ray)
				jy = raz
				local jz = -ray
				wx, wy, wz = i12 * jy + i13 * jz, i22 * jy + i23 * jz, i23 * jy + i33 * jz
				r[K_A1X], r[K_A1Y], r[K_A1Z], r[K_WA1X], r[K_WA1Y], r[K_WA1Z] = 0, jy, jz, wx, wy, wz
				local k1 = ima + (jy * wy + jz * wz)
				-- t2: j = (-raz, 0, rax)
				jx, jz = -raz, rax
				wx, wy, wz = i11 * jx + i13 * jz, i12 * jx + i23 * jz, i13 * jx + i33 * jz
				r[K_A2X], r[K_A2Y], r[K_A2Z], r[K_WA2X], r[K_WA2Y], r[K_WA2Z] = jx, 0, jz, wx, wy, wz
				local k2 = ima + (jx * wx + jz * wz)
				local mn = 1 / kn
				r[K_MN], r[K_MT1], r[K_MT2] = mn, 1 / k1, 1 / k2
				local anx, any = r[K_ANX], r[K_ANY]
				local v0 = avz + awx * anx + awy * any
				r[K_V0] = v0
				if AT_ON then r[K_U] = v0 end
				if pressure then r[K_DIG] = 0
				elseif v0 < -t.restitutionSpeed then a.impact = stamp end
				-- surface friction and bounce, dig, warm start
				local k = cSlot[i]
				local mu, e = surf.mu, surf.e
				local dig, bite
				local biteVar = 0
				local sx, sy = 0, 0
				local ln, l1, l2 = 0, 0, 0
				-- A speculative slot may have been in the margin for several
				-- steps before it presses. Sample dig and bite at the press.
				if (not pressure or a.gN[k] > 0)
					and ((not ISL and a.gStamp[k] == stamp - 1) or (ISL and a.gStamp[k] == a.runPrev)) then
					dig = a.gDig[k]
					-- the bite weakens as the edge works the turf loose
					if a.gN[k] > 0 then bite = a.gBite[k] * biteFade end
					-- (tune.islands: the impulses of a run of another length, scaled to this one)
					local wf = warmF
					if ISL then wf = warmScale(warmF, dt, a.dtPrev, t.warmClosing) end
					-- The ground cache includes the complete reaction to a
					-- landing or a blow through neighbouring wood. Neither is
					-- sustained support. Reusing it can launch a resting baton
					-- even if the substep length stays the same.
					if t.warmClosing > 0 and (v0 >= 0 or (ISL and
						(a.impact == a.runPrev or a.bounceStep == a.runPrev))) then wf = 0 end
					ln, l1, l2 = a.gN[k] * wf, a.gT1[k] * wf, a.gT2[k] * wf
				else
					-- a new contact: how steeply and how fast did it arrive?
					dig = 0
					-- the ground texture: this patch's values (a hash of the
					-- patch and the throw's seed; five numbers in -1..1)
					local tex = surf.texture
					local u1, u2, u3, u4, u5 = 0, 0, 0, 0, 0
					if PITCH then
						-- (tune.ground) the pitch: no hashed cells and no bumps; the material of
						-- its patches where it touched (core/ground), else the surface's own
						if PATCHES then
							local fd = surf.field
							local hd, th = groundStuff(PATCHES, px, py)
							a.gMf[k], a.gEf[k], a.gYf[k] = 1 + fd.muVar * th, 1 + fd.eVar * hd, 1 - fd.digVar * hd
						else
							a.gMf[k], a.gEf[k], a.gYf[k] = 1, 1, 1
						end
					elseif tex then
						-- (math.floor: a true integer; // leaves a float, which the
						-- device's 32-bit Lua will not take into & and >>)
						local cx, cy = floor(px / tex.cell), floor(py / tex.cell)
						local hh = (cx * 0x1B873593 + cy * 0x5BD1E995 + w.groundSeed) & 0xffffffff
						hh = ((hh ~ (hh >> 15)) * 0x2C1B3C6D) & 0xffffffff
						hh = ((hh ~ (hh >> 12)) * 0x297A2D39) & 0xffffffff
						hh = hh ~ (hh >> 15)
						local h2 = ((hh * 0x85EBCA6B) & 0xffffffff) ~ (hh >> 13)
						u1, u2, u3 = (hh & 1023) / 511.5 - 1, ((hh >> 10) & 1023) / 511.5 - 1, ((hh >> 20) & 1023) / 511.5 - 1
						u4, u5 = (h2 & 1023) / 511.5 - 1, ((h2 >> 10) & 1023) / 511.5 - 1
						biteVar = u3
						a.gMf[k], a.gEf[k] = 1 + tex.muVar * u1, 1 + tex.eVar * u2
						-- a bump: the patch is tilted a few degrees (slope up to bump
						-- each way), and a landing faster than bumpSpeed meets it: its
						-- push that step is along the tilted normal (below), so it is
						-- turned, and nothing is added (the ground stays the plane z = 0)
						-- (the slope is scaled by how steeply it comes in: a low
						-- skidding drill barely feels it, a baton dropping end first does)
						if v0 < -tex.bumpSpeed then
							local vt1 = avx + awy * raz - awz * ray
							local vt2 = avy + awz * rax - awx * raz
							local steep = -v0 / sqrt(v0 * v0 + vt1 * vt1 + vt2 * vt2)
							steep = tex.bump * steep * steep
							sx, sy = steep * u4, steep * u5
						end
					else
						a.gMf[k], a.gEf[k] = 1, 1
					end
					if v0 < -surf.digSpeed and surf.dig > 0 then
						local vt1 = avx + awy * raz - awz * ray
						local vt2 = avy + awz * rax - awx * raz
						local steep = -v0 / sqrt(v0 * v0 + vt1 * vt1 + vt2 * vt2)
						local ramp = (-v0 - surf.digSpeed) / surf.digRamp
						if ramp > 1 then ramp = 1 end
						dig = surf.dig * steep * ramp * pointed(a)
						if PITCH then dig = dig * a.gYf[k]   -- (tune.ground) the ground's yield there
						elseif tex then dig = dig * (1 + tex.digVar * u3) end
						local lever = surf.digLever * min(1, dig)
						if pressure then r[K_DIG] = lever
						elseif lever > a.dig then a.dig = lever end
					end
				end
				if not bite then
					-- the turf's bite: an edge or corner that strikes the turf cuts
					-- into it and is held sideways by the turf around it, not only by
					-- sliding friction (an extra friction coefficient), until it works
					-- loose: it catches a spinning kubb's edge and turns the kubb about
					-- it, where a hard floor lets the edge skate. Judged like the dig,
					-- by the edge's own arrival (v0, spin included) and how steep it
					-- is (an edge skimming in cuts the turf less), when the contact
					-- first presses (one made ahead of the touch waits for it).
					bite = 0
					if surf.bite and v0 < -surf.digSpeed then
						local vt1 = avx + awy * raz - awz * ray
						local vt2 = avy + awz * rax - awx * raz
						local steep = -v0 / sqrt(v0 * v0 + vt1 * vt1 + vt2 * vt2)
						local ramp = (-v0 - surf.digSpeed) / surf.digRamp
						if ramp > 1 then ramp = 1 end
						bite = surf.bite * ramp * pointed(a) * steep
						if PITCH then bite = bite * a.gYf[k]   -- (tune.ground) by the ground's yield there
						elseif surf.texture then bite = bite * (1 + surf.texture.digVar * biteVar) end
					end
				end
				a.gDig[k], a.gBite[k] = dig, bite
				r[K_MU] = mu * (1 + dig) * a.gMf[k] + bite
				-- (tune.seatHold) the turf round a seated base holds its foot
				if a.seated and k >= a.seatLo and k <= a.seatHi then r[K_MU] = r[K_MU] + surf.seatMu end
				-- Snow ploughs at the slipping, loaded points on the wood.
				-- The point directly under a tipped piece's centre may be in air.
				local tex = surf.texture
				if t.supportDrag > 0 and tex and tex.footMu then
					local vx = avx + awy * raz - awz * ray
					local vy = avy + awz * rax - awx * raz
					if vx * vx + vy * vy > tex.footSpeed * tex.footSpeed then
						r[K_MU] = r[K_MU] + tex.footMu * DRAG.ends[a.index]
					end
				end
				local ef = 1 - dig
				if ef < 0 then ef = 0 end
				r[K_E] = e * ef * a.gEf[k]
				if surf.dustWork then r[K_E] = dustRestitution(r[K_E], v0, surf.dustWork) end
				r[K_LN], r[K_LT1], r[K_LT2] = ln, l1, l2
				-- (the warm start, last step's impulses, is applied once every
				-- contact is built, below)
				if ln > 0 or l1 ~= 0 or l2 ~= 0 then
					warm = true
				elseif sx ~= 0 or sy ~= 0 then
					-- a landing on a tilted patch (new, so nothing to warm start): this
					-- step's contact takes the patch's normal, as a contact with a
					-- static body does (kind 4: solved as kind 3, stored as the ground)
					r[K_KIND] = 4
					local l = 1 / sqrt(sx * sx + sy * sy + 1)
					local nx, ny, nz = -sx * l, -sy * l, l
					r[K_NX], r[K_NY], r[K_NZ] = nx, ny, nz
					-- tangents (nx is small: t1 = (0, nz, -ny), t2 = n x t1)
					l = 1 / sqrt(nz * nz + ny * ny)
					local t1x, t1y, t1z = 0, nz * l, -ny * l
					local t2x, t2y, t2z = ny * t1z - nz * t1y, nz * t1x - nx * t1z, nx * t1y - ny * t1x
					r[K_T1X], r[K_T1Y], r[K_T1Z], r[K_T2X], r[K_T2Y], r[K_T2Z] = t1x, t1y, t1z, t2x, t2y, t2z
					local jx, jy, jz = ray * nz - raz * ny, raz * nx - rax * nz, rax * ny - ray * nx
					local wx = i11 * jx + i12 * jy + i13 * jz
					local wy = i12 * jx + i22 * jy + i23 * jz
					local wz = i13 * jx + i23 * jy + i33 * jz
					r[K_ANX], r[K_ANY], r[K_ANZ], r[K_WANX], r[K_WANY], r[K_WANZ] = jx, jy, jz, wx, wy, wz
					local kn = ima + (jx * wx + jy * wy + jz * wz)
					jx, jy, jz = ray * t1z - raz * t1y, raz * t1x - rax * t1z, rax * t1y - ray * t1x
					wx = i11 * jx + i12 * jy + i13 * jz
					wy = i12 * jx + i22 * jy + i23 * jz
					wz = i13 * jx + i23 * jy + i33 * jz
					r[K_A1X], r[K_A1Y], r[K_A1Z], r[K_WA1X], r[K_WA1Y], r[K_WA1Z] = jx, jy, jz, wx, wy, wz
					local k1 = ima + (jx * wx + jy * wy + jz * wz)
					jx, jy, jz = ray * t2z - raz * t2y, raz * t2x - rax * t2z, rax * t2y - ray * t2x
					wx = i11 * jx + i12 * jy + i13 * jz
					wy = i12 * jx + i22 * jy + i23 * jz
					wz = i13 * jx + i23 * jy + i33 * jz
					r[K_A2X], r[K_A2Y], r[K_A2Z], r[K_WA2X], r[K_WA2Y], r[K_WA2Z] = jx, jy, jz, wx, wy, wz
					local k2 = ima + (jx * wx + jy * wy + jz * wz)
					r[K_MN], r[K_MT1], r[K_MT2] = 1 / kn, 1 / k1, 1 / k2
					r[K_V0] = avx * nx + avy * ny + avz * nz + awx * r[K_ANX] + awy * r[K_ANY] + awz * r[K_ANZ]
				end
			else
				r[K_NX], r[K_NY], r[K_NZ] = nx, ny, nz
				-- tangents
				local t1x, t1y, t1z
				if nx < 0.57 and nx > -0.57 then
					t1x, t1y, t1z = 0, nz, -ny
				else
					t1x, t1y, t1z = nz, 0, -nx
				end
				local l = 1 / sqrt(t1x * t1x + t1y * t1y + t1z * t1z)
				t1x, t1y, t1z = t1x * l, t1y * l, t1z * l
				local t2x, t2y, t2z = ny * t1z - nz * t1y, nz * t1x - nx * t1z, nx * t1y - ny * t1x
				r[K_T1X], r[K_T1Y], r[K_T1Z], r[K_T2X], r[K_T2Y], r[K_T2Z] = t1x, t1y, t1z, t2x, t2y, t2z
				-- A's angular terms for n, t1, t2
				local jx, jy, jz = ray * nz - raz * ny, raz * nx - rax * nz, rax * ny - ray * nx
				local wx = i11 * jx + i12 * jy + i13 * jz
				local wy = i12 * jx + i22 * jy + i23 * jz
				local wz = i13 * jx + i23 * jy + i33 * jz
				r[K_ANX], r[K_ANY], r[K_ANZ], r[K_WANX], r[K_WANY], r[K_WANZ] = jx, jy, jz, wx, wy, wz
				local kn = ima + (jx * wx + jy * wy + jz * wz)
				jx, jy, jz = ray * t1z - raz * t1y, raz * t1x - rax * t1z, rax * t1y - ray * t1x
				wx = i11 * jx + i12 * jy + i13 * jz
				wy = i12 * jx + i22 * jy + i23 * jz
				wz = i13 * jx + i23 * jy + i33 * jz
				r[K_A1X], r[K_A1Y], r[K_A1Z], r[K_WA1X], r[K_WA1Y], r[K_WA1Z] = jx, jy, jz, wx, wy, wz
				local k1 = ima + (jx * wx + jy * wy + jz * wz)
				jx, jy, jz = ray * t2z - raz * t2y, raz * t2x - rax * t2z, rax * t2y - ray * t2x
				wx = i11 * jx + i12 * jy + i13 * jz
				wy = i12 * jx + i22 * jy + i23 * jz
				wz = i13 * jx + i23 * jy + i33 * jz
				r[K_A2X], r[K_A2Y], r[K_A2Z], r[K_WA2X], r[K_WA2Y], r[K_WA2Z] = jx, jy, jz, wx, wy, wz
				local k2 = ima + (jx * wx + jy * wy + jz * wz)
				local v0 = avx * nx + avy * ny + avz * nz
					+ awx * r[K_ANX] + awy * r[K_ANY] + awz * r[K_ANZ]
				if b then
					r[K_KIND] = 2
					local imb = b.im
					local j11, j12, j13, j22, j23, j33 = b.i11, b.i12, b.i13, b.i22, b.i23, b.i33
					-- B's arm reaches B's own surface: P is on A, and a contact made
					-- ahead of the touch (sep > 0) meets B sep along the normal
					-- short of it. (Along n it moves no normal impulse's torque, only
					-- friction's: the baton's drag down a kubb's face, levered from
					-- the baton's side of the gap, held the kubb back from tipping.)
					local rbx, rby, rbz = px - nx * sep - b.x, py - ny * sep - b.y, pz - nz * sep - b.z
					kn, k1, k2 = kn + imb, k1 + imb, k2 + imb
					jx, jy, jz = rby * nz - rbz * ny, rbz * nx - rbx * nz, rbx * ny - rby * nx
					wx = j11 * jx + j12 * jy + j13 * jz
					wy = j12 * jx + j22 * jy + j23 * jz
					wz = j13 * jx + j23 * jy + j33 * jz
					r[K_BNX], r[K_BNY], r[K_BNZ], r[K_WBNX], r[K_WBNY], r[K_WBNZ] = jx, jy, jz, wx, wy, wz
					kn = kn + (jx * wx + jy * wy + jz * wz)
					jx, jy, jz = rby * t1z - rbz * t1y, rbz * t1x - rbx * t1z, rbx * t1y - rby * t1x
					wx = j11 * jx + j12 * jy + j13 * jz
					wy = j12 * jx + j22 * jy + j23 * jz
					wz = j13 * jx + j23 * jy + j33 * jz
					r[K_B1X], r[K_B1Y], r[K_B1Z], r[K_WB1X], r[K_WB1Y], r[K_WB1Z] = jx, jy, jz, wx, wy, wz
					k1 = k1 + (jx * wx + jy * wy + jz * wz)
					jx, jy, jz = rby * t2z - rbz * t2y, rbz * t2x - rbx * t2z, rbx * t2y - rby * t2x
					wx = j11 * jx + j12 * jy + j13 * jz
					wy = j12 * jx + j22 * jy + j23 * jz
					wz = j13 * jx + j23 * jy + j33 * jz
					r[K_B2X], r[K_B2Y], r[K_B2Z], r[K_WB2X], r[K_WB2Y], r[K_WB2Z] = jx, jy, jz, wx, wy, wz
					k2 = k2 + (jx * wx + jy * wy + jz * wz)
					v0 = v0 - (b.vx * nx + b.vy * ny + b.vz * nz)
						- (b.wx * r[K_BNX] + b.wy * r[K_BNY] + b.wz * r[K_BNZ])
				else
					r[K_KIND] = 3
				end
				r[K_MN], r[K_MT1], r[K_MT2] = 1 / kn, 1 / k1, 1 / k2
				r[K_V0] = v0
				r[K_MU], r[K_E] = pairMu, pairE
				r[K_LN] = 0
				-- (tune.islands) the same contact in A's last run, by its feature: warm started
				-- as the ground's are (a rim's manifold, slots 11 and 12, starts at zero)
				if ISL and WARMP and a.pw.n > 0 then
					local pw = a.pw
					local prev, f = a.runPrev, cFeat[i]
					local other = (cA[i] == a) and cB[i] or cA[i]
					local s = cSlot[i]
					if s ~= 11 and s ~= 12 then
						local PS, PF, PB = pw.S, pw.F, pw.B
						for q = 1, pw.n do
							if PS[q] == prev and PF[q] == f and PB[q] == other then
								local sc = warmScale(warmF, dt, a.dtPrev, t.warmClosing)
								if t.warmClosing > 0 and v0 >= 0 then sc = 0 end
								local ln = pw.N[q] * sc
								local fx, fy, fz = pw.X[q] * sc, pw.Y[q] * sc, pw.Z[q] * sc
								r[K_LN] = ln
								r[K_LT1] = fx * t1x + fy * t1y + fz * t1z
								r[K_LT2] = fx * t2x + fy * t2y + fz * t2z
								warm = true
								break
							end
						end
					end
				end
			end
		end
	end
	nRec = m
	-- a rim baton's ends: the records each end makes against the ground or one piece, with
	-- one normal, are one manifold (solveManifold). Its ground contacts are slots 1, 3 to
	-- rimN + 1 (the end at -u) and 2, rimN + 2 to 2 rimN (+u); its contacts with a piece
	-- slots 11 and 12
	-- (core/collide). Rounded blocks can also have several points on
	-- flat ground. Each gets one patch (3), including speculative points
	-- so that the set of loaded corners can change inside a solve.
	-- Patch 4 groups aligned points between the same two blocks.
	MANIFOLDS = false
	if anyRim or t.supportPatch > 0 or t.blockPatch > 0 then
		nGH = 0
		for i = 1, m do
			local r = REC[i]
			r[K_GN] = 0
			local a, idx = r[K_A], r[K_IDX]
			local s = cSlot[idx]
			local e = 0
			local kind = r[K_KIND]
			if kind == 1 or kind == 4 then
				-- (a landing on a tilted patch, kind 4, has the patch's normal: all of an end's
				-- points are in one patch)
				if kind == 1 and t.supportPatch > 0 and a.sideRadius then
					e = 3
				elseif a.rim > 0 then
					e = (s == 1 or (s >= 3 and s <= a.rimN + 1)) and 1 or 2
				end
			elseif t.blockPatch > 0 and kind == 2 and a.sideRadius and r[K_B].sideRadius then
				e = 4
			elseif s == 11 or s == 12 then
				e = s
			end
			if e > 0 then
				local b = r[K_B]
				local nx, ny, nz = r[K_NX], r[K_NY], r[K_NZ]
				local head = nil
				for g = 1, nGH do
					local h = REC[GH[g]]
					-- An end slot belongs to the original rim and its
					-- partner, even where both static partners become false.
					local j = h[K_IDX]
					if GE[g] == e and h[K_A] == a and h[K_B] == b and h[K_GN] < MF_MAX
						and (body.tune.rounded <= 0 or
							(cA[j] == cA[idx] and cB[j] == cB[idx]))
						and h[K_KIND] == r[K_KIND]
						and h[K_NX] * nx + h[K_NY] * ny + h[K_NZ] * nz > 0.9999 then
						head = h
						break
					end
				end
				r[K_PX], r[K_PY], r[K_PZ], r[K_PS] = cPx[idx], cPy[idx], cPz[idx], cSep[idx]
				if head then
					local k = head[K_GN]
					head[K_G1 + k] = i
					head[K_GN] = k + 1
					r[K_GN], r[K_GH] = -1, head[K_G1]
					MANIFOLDS = true
				else
					nGH = nGH + 1
					GH[nGH], GE[nGH] = i, e
					r[K_GN], r[K_G1], r[K_TW], r[K_GF] = 1, i, 0, -1
				end
			end
		end
		-- a manifold of one point is a contact as any other
		for g = 1, nGH do
			local h = REC[GH[g]]
			if GE[g] == 3 and t.coupledDig > 0 and pressure then
				local a = h[K_A]
				for q = 0, h[K_GN] - 1 do
					if a.dig > 0 or REC[h[K_G1 + q]][K_DIG] > 0 then
						h.solveDig, a.digStep = true, stamp
						h.dwx, h.dwy, h.dwz = 0, 0, 0
						h.axisX, h.axisY, h.axisZ = a.r13, a.r23, a.r33
						break
					end
				end
			end
			if h[K_GN] == 1 then
				h[K_GN] = 0
			else
				preparePatch(h)
				if t.contactFrame > 0 and GE[g] ~= 3 and GE[g] ~= 4 then
					manifoldFrame(h[K_A])
					if h[K_KIND] == 2 then manifoldFrame(h[K_B]) end
				end
			end
		end
	end
	-- warm start the ground contacts (n = +z, t1 = +x, t2 = +y), after every
	-- contact has taken its approach speed (v0) from the velocities the step
	-- began with: applied as each was built, a piece's later corners read its
	-- speed with its earlier corners' warm start in it, and after a hard
	-- landing (last step's impulses, the bounce's among them, are large) a
	-- corner at rest read an approach of metres a second and was given a
	-- bounce off it (docs/notes/physics.md, "Physics", "The bounce reaches the row")
	if warm then
		for i = 1, m do
			local r = REC[i]
			local kind = r[K_KIND]
			if ISL and (kind == 2 or kind == 3) and r[K_IDX] <= nPair then
				-- (tune.islands) a pair contact's warm start: its push and friction on both
				local ln, l1, l2 = r[K_LN], r[K_LT1], r[K_LT2]
				if ln > 0 or l1 ~= 0 or l2 ~= 0 then
					local a = r[K_A]
					local px = ln * r[K_NX] + l1 * r[K_T1X] + l2 * r[K_T2X]
					local py = ln * r[K_NY] + l1 * r[K_T1Y] + l2 * r[K_T2Y]
					local pz = ln * r[K_NZ] + l1 * r[K_T1Z] + l2 * r[K_T2Z]
					local ima = a.im
					a.vx, a.vy, a.vz = a.vx + ima * px, a.vy + ima * py, a.vz + ima * pz
					a.wx = a.wx + ln * r[K_WANX] + l1 * r[K_WA1X] + l2 * r[K_WA2X]
					a.wy = a.wy + ln * r[K_WANY] + l1 * r[K_WA1Y] + l2 * r[K_WA2Y]
					a.wz = a.wz + ln * r[K_WANZ] + l1 * r[K_WA1Z] + l2 * r[K_WA2Z]
					if kind == 2 then
						local b = r[K_B]
						local imb = b.im
						b.vx, b.vy, b.vz = b.vx - imb * px, b.vy - imb * py, b.vz - imb * pz
						b.wx = b.wx - ln * r[K_WBNX] - l1 * r[K_WB1X] - l2 * r[K_WB2X]
						b.wy = b.wy - ln * r[K_WBNY] - l1 * r[K_WB1Y] - l2 * r[K_WB2Y]
						b.wz = b.wz - ln * r[K_WBNZ] - l1 * r[K_WB1Z] - l2 * r[K_WB2Z]
					end
				end
			elseif kind == 4 then
				-- (tune.ground) a ground contact on the pitch: along its own normal and tangents
				-- (a landing on the plane's tilted patch, kind 4, is new: nothing to apply)
				local ln, l1, l2 = r[K_LN], r[K_LT1], r[K_LT2]
				if ln > 0 or l1 ~= 0 or l2 ~= 0 then
					local a = r[K_A]
					local px = ln * r[K_NX] + l1 * r[K_T1X] + l2 * r[K_T2X]
					local py = ln * r[K_NY] + l1 * r[K_T1Y] + l2 * r[K_T2Y]
					local pz = ln * r[K_NZ] + l1 * r[K_T1Z] + l2 * r[K_T2Z]
					local ima = a.im
					a.vx, a.vy, a.vz = a.vx + ima * px, a.vy + ima * py, a.vz + ima * pz
					a.wx = a.wx + ln * r[K_WANX] + l1 * r[K_WA1X] + l2 * r[K_WA2X]
					a.wy = a.wy + ln * r[K_WANY] + l1 * r[K_WA1Y] + l2 * r[K_WA2Y]
					a.wz = a.wz + ln * r[K_WANZ] + l1 * r[K_WA1Z] + l2 * r[K_WA2Z]
				end
			elseif kind == 1 then
				local ln, l1, l2 = r[K_LN], r[K_LT1], r[K_LT2]
				if ln > 0 or l1 ~= 0 or l2 ~= 0 then
					local a = r[K_A]
					local ima = a.im
					a.vx, a.vy, a.vz = a.vx + ima * l1, a.vy + ima * l2, a.vz + ima * ln
					a.wx = a.wx + ln * r[K_WANX] + l1 * r[K_WA1X] + l2 * r[K_WA2X]
					a.wy = a.wy + ln * r[K_WANY] + l1 * r[K_WA1Y] + l2 * r[K_WA2Y]
					a.wz = a.wz + ln * r[K_WANZ] + l1 * r[K_WA1Z] + l2 * r[K_WA2Z]
				end
			end
		end
	end

	if P then local now = pc(); P.prepare = P.prepare + now - pt; pt = now end
	-- 4. solve with the push bias
	local groupCount = t.contactIterations > 0 and m > 0 and contactGroups.prepare(m)
	if groupCount and t.iterations > 0 then
		contactGroups.solve(K_BIAS, groupCount, t.iterations, t)
	else
		for _ = 1, t.iterations do solve(K_BIAS, REC, m) end
	end
	-- The swept margin finds candidates. Only a solved impulse can
	-- interrupt free flight, including the air's turn on a drill.
	if pressure then
		for i = 1, m do
			local r = REC[i]
			if r[K_LN] > 0 then
				r[K_A].cStep = stamp
				if r[K_B] then r[K_B].cStep = stamp end
			end
		end
	end

	if P then local now = pc(); P.solve = P.solve + now - pt; pt = now end
	-- 5. integrate positions (quaternion step, normalize, rotation matrix and
	-- world inverse inertia: quat.integrate and body.updateDerived written out).
	-- A body with no contact this step moves by the mean of its velocity
	-- before and after the forces (the trapezoid: exact for gravity, and what
	-- flight.carry's midpoint steps do), so a throw flies as far as the aim
	-- says; the semi-implicit move (the velocity after) dropped g dt t / 2 and
	-- came down 2 to 3 cm short. A body in contact moves by its solved
	-- velocity, so a piece at rest stays put.
	local h = 0.5 * dt
	for i = 1, nb do
		local b = bodies[i]
		if b.awake and (not ISL or b.inRun == stamp) then
			if b.cStep == stamp then
				if t.contactMomentum > 0 then
					b.oldAx, b.oldAy, b.oldAz = b.r13, b.r23, b.r33
				end
				b.x, b.y, b.z = b.x + b.vx * dt, b.y + b.vy * dt, b.z + b.vz * dt
			else
				moveFree(b, OVX[i], OVY[i], OVZ[i], h)
			end
			local drillTurn = inAir and b == proj and b.aeroK
			if b.cStep ~= stamp and t.freeTurn > 0 and useGyro and b.Ix == b.Iy
				and (not drillTurn or b.aeroK == 0) then
				-- The implicit gyro prediction belongs to the contact
				-- solver. Without a load, start from the original spin.
				body.freeTurn(b, OWX[i], OWY[i], OWZ[i], dt)
			elseif drillTurn and b.cStep ~= stamp then
				-- the thrown piece in flight: its turn in substeps (flightTurn)
				flightTurn(w, b, dt, t.flightTurns, useGyro)
			else
				local qw, qx, qy, qz = b.qw, b.qx, b.qy, b.qz
				local wx, wy, wz = b.wx, b.wy, b.wz
				local dw = -(wx * qx + wy * qy + wz * qz)
				local dx = wx * qw + wy * qz - wz * qy
				local dy = wy * qw + wz * qx - wx * qz
				local dz = wz * qw + wx * qy - wy * qx
				qw, qx, qy, qz = qw + h * dw, qx + h * dx, qy + h * dy, qz + h * dz
				local qn = sqrt(qw * qw + qx * qx + qy * qy + qz * qz)
				if qn < 1e-12 then
					qw, qx, qy, qz = 1, 0, 0, 0
				else
					qn = 1 / qn
					qw, qx, qy, qz = qw * qn, qx * qn, qy * qn, qz * qn
				end
				b.qw, b.qx, b.qy, b.qz = qw, qx, qy, qz
				local xx, yy, zz = qx * qx, qy * qy, qz * qz
				local xy, xz, yz = qx * qy, qx * qz, qy * qz
				local xw, yw, zw = qw * qx, qw * qy, qw * qz
				local r11, r12, r13 = 1 - 2 * (yy + zz), 2 * (xy - zw), 2 * (xz + yw)
				local r21, r22, r23 = 2 * (xy + zw), 1 - 2 * (xx + zz), 2 * (yz - xw)
				local r31, r32, r33 = 2 * (xz - yw), 2 * (yz + xw), 1 - 2 * (xx + yy)
				b.r11, b.r12, b.r13, b.r21, b.r22, b.r23, b.r31, b.r32, b.r33 = r11, r12, r13, r21, r22, r23, r31, r32, r33
				local ia, ic, ie = b.iIx, b.iIy, b.iIz
				b.i11 = r11 * r11 * ia + r12 * r12 * ic + r13 * r13 * ie
				b.i12 = r11 * r21 * ia + r12 * r22 * ic + r13 * r23 * ie
				b.i13 = r11 * r31 * ia + r12 * r32 * ic + r13 * r33 * ie
				b.i22 = r21 * r21 * ia + r22 * r22 * ic + r23 * r23 * ie
				b.i23 = r21 * r31 * ia + r22 * r32 * ic + r23 * r33 * ie
				b.i33 = r31 * r31 * ia + r32 * r32 * ic + r33 * r33 * ie
			end
		end
	end

	if P then local now = pc(); P.integrate = P.integrate + now - pt; pt = now end
	-- 6. relax: remove the push-apart speed
	if groupCount and t.relaxIterations > 0 then
		contactGroups.solve(K_RELAX, groupCount, t.relaxIterations, t)
	else
		for _ = 1, t.relaxIterations do solve(K_RELAX, REC, m) end
	end

	if P then local now = pc(); P.relax = P.relax + now - pt; pt = now end
	-- 7. restitution, the bounce of each contact that arrived faster than
	-- restitutionSpeed and pressed this step: the target is -e times its
	-- approach speed before the solve (v0). (Several passes: a box landing
	-- flat has four corners, and one pass in order over them tips it and
	-- overshoots the bounce.) A bounce between two pieces is solved together
	-- with every other contact of those pieces that pressed this step (their
	-- footing on the ground, a neighbour), held to the target they had in the
	-- relax pass: applied alone, a baton's bounce off a standing kubb drove
	-- the kubb into the ground and the ground threw it up the next step.
	-- Friction is solved in these passes too, capped at mu times the
	-- contact's whole normal impulse (the push, the relax and the bounce):
	-- in the bias passes a speculative contact's impulse only takes the
	-- approach speed past the gap still to close, so a landing kept 0.6 to
	-- 0.9 of its ground speed, and how much depended on where the step fell
	-- (docs/notes/physics.md, "Physics", "Friction in the bounce").
	-- The bounce reaches the whole group of awake pieces pressed together,
	-- not only the pieces that bounce: a baton striking the front of a row
	-- of touching kubbs strikes the row, and with the bounce cut off at the
	-- front kubb's own contacts the second kubb was free in these passes, so
	-- the front two took the blow as a light pair, met the third a step later
	-- and stopped (docs/notes/physics.md, "Physics", "The bounce reaches the row"). When
	-- it reaches past the pieces that bounce (a row), the passes run until
	-- the impulses settle (restitutionTol), up to restitutionMaxIterations:
	-- each pass carries the push one kubb further, and four left it short
	-- of the far kubbs. Any other bounce keeps restitutionIterations: run to
	-- the limit there, a sliding contact's friction and its push fed each
	-- other pass after pass (a spinning baton's corner swung between all of
	-- its bounce and none), and the fuzz's energy rises went from 5 to 24.
	local rs = t.restitutionSpeed
	if ISL and WARMP then
		for i = 1, m do
			local r = REC[i]
			r[K_LW], r[K_LW1], r[K_LW2] = r[K_LN], r[K_LT1], r[K_LT2]
		end
	end
	local any, pair, row = false, false, false
	for i = 1, m do
		local r = REC[i]
		-- A nearer point on the ground or another piece can unload
		-- a speculative contact completely. Its earlier trial peak
		-- must not start a rebound. The normal constraint stays in
		-- the patch so a real rebound can still bring it into play.
		if pressure and r[K_LN] == 0 then
			r[K_LNMAX] = 0
		end
		-- A fully plugged end has zero restitution. It still needs the
		-- same coupled impact solve, with zero normal speed as the target.
		local dug = r[K_KIND] == 1 and r[K_A].digStep == stamp
		r.impact = r[K_V0] < -rs and r[K_LNMAX] > 0 and (r[K_E] > 0 or dug)
		if r.impact then
			any = true
			local kind = r[K_KIND]
			-- Converge the entire turf patch even on a flat landing.
			-- A microscopic tilt can round the dig lever to zero, but
			-- friction still transfers pressure between heel and toe.
			if dug or (kind == 1 and stiffness > 0 and r[K_A].sideRadius) then
				r[K_A].rowStep, row = stamp, true
			end
			if kind ~= 1 then
				pair = true
				r[K_A].bounceStep = stamp
				if kind == 2 then r[K_B].bounceStep = stamp end
			end
		end
	end
	if pair then
		-- spread the mark through every pressing contact between two awake
		-- pieces (a row of n needs n passes; usually one finds nothing new)
		local grew = true
		while grew do
			grew = false
			for i = 1, m do
				local r = REC[i]
				if r[K_KIND] == 2 and r[K_LNMAX] > 0 then
					local a, b = r[K_A], r[K_B]
					if a.bounceStep == stamp then
						if b.bounceStep ~= stamp then
							b.bounceStep = stamp; b.rowStep = stamp; grew = true; row = true
						end
					elseif b.bounceStep == stamp then
						a.bounceStep = stamp; a.rowStep = stamp; grew = true; row = true
					end
				end
			end
		end
		-- The reaction under a struck block couples the wood impulse
		-- to the turf just as an extra piece couples a row. Continue
		-- only that connected group until the usual impulse tolerance.
		if t.supportPatch > 0 and MANIFOLDS then
			for g = 1, nGH do
				local h = REC[GH[g]]
				local a = h[K_A]
				if GE[g] == 3 and a.bounceStep == stamp then
					for q = 0, h[K_GN] - 1 do
						if REC[h[K_G1 + q]][K_LNMAX] > 0 then
							a.rowStep, row = stamp, true
							break
						end
					end
				end
			end
		end
		if row then
			-- the islands that grew: spread rowStep from the pieces the bounce
			-- reached through the same contacts, so only their contacts get the
			-- extra passes (a bounce elsewhere in the step keeps its four)
			grew = true
			while grew do
				grew = false
				for i = 1, m do
					local r = REC[i]
					if r[K_KIND] == 2 and r[K_LNMAX] > 0 then
						local a, b = r[K_A], r[K_B]
						if a.rowStep == stamp then
							if b.rowStep ~= stamp then b.rowStep = stamp; grew = true end
						elseif b.rowStep == stamp then
							a.rowStep = stamp; grew = true
						end
					end
				end
			end
		end
	end
	if any then
		local nb = 0
		if MANIFOLDS then
			-- a manifold goes into the bounce passes whole, or not at all: K_GF marks one with
			-- a record the passes take (by the rules below)
			for g = 1, nGH do
				local h = REC[GH[g]]
				h[K_GF] = -1
				for q = 0, h[K_GN] - 1 do
					local r = REC[h[K_G1 + q]]
					local a, kind = r[K_A], r[K_KIND]
					if r.impact or (r[K_LNMAX] > 0 and pair and (a.bounceStep == stamp
						or (kind == 2 and r[K_B].bounceStep == stamp))) then
						h[K_GF] = stamp
					end
				end
			end
		end
		for i = 1, m do
			local r = REC[i]
			local v0 = r[K_V0]
			local a, kind = r[K_A], r[K_KIND]
			local gn = MANIFOLDS and r[K_GN] or 0
			if gn ~= 0 then
				local h = (gn > 0) and r or REC[r[K_GH]]
				if h[K_GF] == stamp then
					nb = nb + 1
					BOUNCE[nb] = r
					if r.impact then
						r[K_REST] = -r[K_E] * v0
					else
						r[K_REST] = r[K_RELAX]
						if AT_ON and kind == 1 and r[K_U] < -rs and r[K_E] > 0
							and (not a.sideRadius or t.supportPatch == 0 or r[K_LNMAX] > 0) then
							r[K_REST] = -r[K_E] * r[K_U]
						end
					end
				end
			elseif r.impact then
				nb = nb + 1
				BOUNCE[nb] = r
				r[K_REST] = -r[K_E] * v0
			elseif pair and r[K_LNMAX] > 0 and (a.bounceStep == stamp
				or (kind == 2 and r[K_B].bounceStep == stamp)) then
				nb = nb + 1
				BOUNCE[nb] = r
				r[K_REST] = r[K_RELAX]
				-- (tune.atTouch) a piece's footing that a blow drove into the ground inside
				-- this step (no approach when the step began) bounces off it as a landing
				-- does, -e times the approach it met. Held at rest instead, the ground took
				-- a baton's downward push on a kubb's top edge with no give back
				if AT_ON and kind == 1 and r[K_U] < -rs and r[K_E] > 0 then r[K_REST] = -r[K_E] * r[K_U] end
			end
		end
		if MANIFOLDS and stiffness > 0 then
			for g = 1, nGH do
				local h = REC[GH[g]]
				if GE[g] == 3 and h[K_GF] == stamp then
					DRAG.loadTurf(h, stiffness, rs, dt, PITCH)
				end
			end
		end
		local tol, least, most = t.restitutionTol, t.restitutionIterations, t.restitutionMaxIterations
		if not row then most = least end
		local passes = 0
		-- (restitutionIterations 0 turns the bounce off: a diagnostic, docs/notes/physics.md)
		while least > 0 do
			local dm = solve(K_REST, BOUNCE, nb)
			passes = passes + 1
			if passes >= most or (passes >= least and dm < tol) then break end
			if passes == least and row then
				-- past restitutionIterations only the rows' contacts go on
				local k = 0
				for i = 1, nb do
					local r = BOUNCE[i]
					if r[K_A].rowStep == stamp or (r[K_KIND] == 2 and r[K_B].rowStep == stamp) then
						k = k + 1
						BOUNCE[k] = r
					end
				end
				nb = k
			end
		end
		w.bouncePasses = w.bouncePasses + passes
	end

	if P then local now = pc(); P.restitution = P.restitution + now - pt; pt = now end
	-- Impulses up to and including rebound were computed at the old pose.
	-- For equal transverse inertias, I_old = Ix Id + (Iz-Ix) u u^T where
	-- u was the long axis. The gyro prediction is a change in velocity
	-- caused by rotating the inertia, not an external impulse. Remove it
	-- before converting the contact solution into world angular momentum.
	if t.contactMomentum > 0 and useGyro and m > 0 then
		for i = 1, nb do
			local b = bodies[i]
			if b.awake and b.cStep == stamp and (not ISL or b.inRun == stamp) and b.Ix == b.Iy then
				local x, y, z = b.oldAx, b.oldAy, b.oldAz
				local wx, wy, wz = b.wx-b.gyroX, b.wy-b.gyroY, b.wz-b.gyroZ
				local d = (b.Iz-b.Ix) * (wx*x + wy*y + wz*z)
				b.wx, b.wy, b.wz = body.invInertiaMul(b, b.Ix*wx+d*x, b.Ix*wy+d*y, b.Ix*wz+d*z)
			end
		end
	end
	-- 8. store ground impulses; touches
	local proj = w.projectile
	for i = 1, m do
		local r = REC[i]
		local idx = r[K_IDX]
		local kind = r[K_KIND]
		-- A contact can unload again during restitution. Discard its
		-- peak before recording any hit, sound, support or first touch.
		if pressure and r[K_LN] == 0 then r[K_LNMAX] = 0 end
		if kind == 1 or kind == 4 then
			local a = r[K_A]
			local k = cSlot[idx]
			local ln = r[K_LN]
			local l1, l2 = r[K_LT1], r[K_LT2]
			if kind == 4 then
				-- (its friction in the ground's x and y, for next step's warm start)
				l1, l2 = l1 * r[K_T1X] + l2 * r[K_T2X], l1 * r[K_T1Y] + l2 * r[K_T2Y]
			end
			a.gStamp[k], a.gN[k], a.gT1[k], a.gT2[k] = stamp, ln, l1, l2
			if pressure and ln > 0 then
				if r[K_V0] < -t.restitutionSpeed then a.impact = stamp end
				if r[K_DIG] > a.dig then a.dig = r[K_DIG] end
			end
			if t.supportDrag > 0 and ln > 0 then
				-- Ground records are contiguous per body, in generation order.
				if a.groundImpulse == 0 then DRAG.first[a.index] = i end
				DRAG.last[a.index] = i
			end
			a.groundImpulse = a.groundImpulse + ln
			if w.onContact and a == proj and r[K_LNMAX] > 0 then
				w.onContact(w.time, a, nil, r[K_LNMAX], ln)
			end
			-- any piece striking the ground (faster than restitutionSpeed): a
			-- renderer's impacts (session/throw); nil costs one test
			if w.onGround and r[K_LNMAX] > 0 and r[K_V0] < -t.restitutionSpeed then
				w.onGround(w.time, a, r[K_LNMAX], cPx[idx], cPy[idx], -r[K_V0])
			end
			if r[K_LNMAX] > 0 and a == proj and not w.firstContact then
				-- the dead landing (tune.deadLanding): caught, it stops where it touched and
				-- keeps its spin about the long axis and nothing else of its turn. It then
				-- lies down and rolls (the top of world.step)
				if t.deadLanding > 0 and a.flySpin then
					local nose = -a.r33
					if nose >= sin(rad(t.deadNoseMin)) and nose <= sin(rad(t.deadNoseMax))
						and abs(a.flySpin) >= t.deadSpinMin and a.flyTurn <= t.deadTurnMax
						and a.flyYaw <= sin(rad(t.deadYawMax)) then
						w.deadLanded = true
						local k = t.deadSpin * a.flySpin
						a.vx, a.vy, a.vz = a.vx * t.deadRun, a.vy * t.deadRun, 0
						a.wx, a.wy, a.wz = k * a.r13, k * a.r23, k * a.r33
						a.dead, a.deadAt = k, w.time
					end
				end
				noteContact(w, a, nil, cPx[idx], cPy[idx], cPz[idx])
			end
		elseif r[K_LNMAX] > 0 then
			-- what holds a piece up, for its sleep: a sleeping or static piece,
			-- or an awake one (propBy); and an awake piece it presses on is a
			-- mate, whose sleep timer it waits for (the sleep test below)
			local a = r[K_A]
			if kind == 3 then
				a.restStep = stamp
				if a.shape == 2 then
					-- (the push of the pieces it rests on: pairRoll, below)
					if a.rrStamp ~= stamp then a.rrStamp, a.rrImp = stamp, 0 end
					a.rrImp = a.rrImp + r[K_LN]
				end
			else
				local b = r[K_B]
				if a.shape == 2 then
					if a.rrStamp ~= stamp then a.rrStamp, a.rrImp = stamp, 0 end
					a.rrImp = a.rrImp + r[K_LN]
				end
				if b.shape == 2 then
					if b.rrStamp ~= stamp then b.rrStamp, b.rrImp = stamp, 0 end
					b.rrImp = b.rrImp + r[K_LN]
				end
				a.propStep, a.propBy = stamp, b
				b.propStep, b.propBy = stamp, a
				local ta, tb = a.sleepTime, b.sleepTime
				if a.mateStep ~= stamp then a.mateStep, a.mateMin = stamp, tb
				elseif tb < a.mateMin then a.mateMin = tb end
				if b.mateStep ~= stamp then b.mateStep, b.mateMin = stamp, ta
				elseif ta < b.mateMin then b.mateMin = ta end
			end
			local other = cB[idx]
			local first = cA[idx]
			-- (the listener gets the largest accumulated normal impulse of the step's passes
			-- and the net one the step left, which is what passed: Codex on #49)
			if w.onContact then w.onContact(w.time, first, other, r[K_LNMAX], r[K_LN]) end
			first.touched, other.touched = true, true
			-- the first moment each body is struck (render/burst: the burst and
			-- knock come at the impact); one test a contact, no arithmetic
			if not first.touchT then first.touchT = w.time end
			if not other.touchT then other.touchT = w.time end
			if proj and not w.firstHit and (first == proj or other == proj) then
				noteContact(w, proj, (first == proj) and other or first, cPx[idx], cPy[idx], cPz[idx])
			end
		end
	end

	if t.supportGraph > 0 and nPair > 0 then DRAG.markSupports(stamp, m, nPair) end

	if ISL and WARMP then
		-- (tune.islands) each pair contact's impulses, by its feature, on its A: next run's warm start
		for i = 1, m do
			local r = REC[i]
			local kind = r[K_KIND]
			local idx = r[K_IDX]
			if (kind == 2 or kind == 3) and idx <= nPair then
				local a = r[K_A]
				local pw = a.pw   -- (made with the body: core/body)
				local PS = pw.S
				local q = 1
				while q <= pw.n and PS[q] == stamp do q = q + 1 end
				if q > pw.n then pw.n = q end
				-- (what the push and relax passes left, not the bounce: next run starts from the
				-- contact's push, not from this run's impact)
				local ln, l1, l2 = r[K_LW], r[K_LW1], r[K_LW2]
				PS[q], pw.F[q], pw.B[q], pw.N[q] = stamp, cFeat[idx], (cA[idx] == a) and cB[idx] or cA[idx], ln
				pw.X[q] = l1 * r[K_T1X] + l2 * r[K_T2X]
				pw.Y[q] = l1 * r[K_T1Y] + l2 * r[K_T2Y]
				pw.Z[q] = l1 * r[K_T1Z] + l2 * r[K_T2Z]
			end
		end
	end
	if P then local now = pc(); P.store = P.store + now - pt; pt = now end
	-- rolling resistance and dig, then sleep and bookkeeping
	w.time = w.time + dt
	if not ISL then w.steps = stamp + 1 end
	local sinTopple = sin(rad(t.toppleDeg))
	local half, len, om = t.pitchHalfWidth, t.pitchLength, t.outMargin
	local sleepLin2, sleepAng2, sleepTime = t.sleepLin * t.sleepLin, t.sleepAng * t.sleepAng, t.sleepTime
	for i = 1, nb do
		local b = bodies[i]
		if b.awake and (not ISL or b.inRun == stamp) then
			local gi = b.groundImpulse
			if gi <= 0 then b.plough = 0 end   -- off the ground: the ploughed snow is left behind
			if gi > 0 then
				-- the ground's push this step, as the turf feels it: all of it,
				-- except in a step where a contact struck (faster than
				-- restitutionSpeed), when only the weight's share: the strike is
				-- taken by the contacts and the dig, and one hard step must not
				-- stop a turn or a slide the plug lets go
				local load = gi
				if b.impact == stamp then
					local wt = b.m * g * dt
					if load > wt then load = wt end
				end
				if b.shape == 2 then
					-- a baton: its spin taken in two parts, each held by an angular
					-- impulse (lever times the ground's impulse), never past stopping
					-- that part: its end-over-end turn by the plug (dig) and
					-- batonTurnHold of the rolling resistance (surf.roll), its roll
					-- about the long axis by the plug and all of it. As one vector
					-- (rollResist) a spin with any part along the long axis, where
					-- the baton turns most easily, read as nearly stopped, and a
					-- baton landing on an end lost all of its spin in that step and
					-- went on without turning (Tyler's play test, 2026-11-15:
					-- "gliding"; tools/batonprobe.lua)
					local ux, uy, uz = b.r13, b.r23, b.r33
					local wx, wy, wz = b.wx, b.wy, b.wz
					local wu = wx * ux + wy * uy + wz * uz
					local px, py, pz = wx - wu * ux, wy - wu * uy, wz - wu * uz
					local i11, i12, i13, i22, i23, i33 = b.i11, b.i12, b.i13, b.i22, b.i23, b.i33
					-- (rolling resistance is the turf giving under the ground's push,
					-- `load` above: a landing's turn loss is the plug's)
					local gr = load
					local L = b.dig * gi + t.batonTurnHold * surf.roll * gr
					local p2 = px * px + py * py + pz * pz
					if L > 0 and p2 > 1e-12 then
						local pn = sqrt(p2)
						local ex, ey, ez = px / pn, py / pn, pz / pn
						local ix = i11 * ex + i12 * ey + i13 * ez
						local iy = i12 * ex + i22 * ey + i23 * ez
						local iz = i13 * ex + i23 * ey + i33 * ez
						local stop = pn / (ex * ix + ey * iy + ez * iz)
						if L > stop then L = stop end
						wx, wy, wz = wx - L * ix, wy - L * iy, wz - L * iz
					end
					L = b.dig * gi + surf.roll * gr
					if L > 0 and (wu > 1e-9 or wu < -1e-9) then
						local ix = i11 * ux + i12 * uy + i13 * uz
						local iy = i12 * ux + i22 * uy + i23 * uz
						local iz = i13 * ux + i23 * uy + i33 * uz
						local stop = wu / (ux * ix + uy * iy + uz * iz)
						if stop < 0 then stop = -stop end
						if L > stop then L = stop end
						if wu < 0 then L = -L end
						wx, wy, wz = wx - L * ix, wy - L * iy, wz - L * iz
					end
					b.wx, b.wy, b.wz = wx, wy, wz
				elseif b.digStep == stamp then
					-- Already solved at the loaded support.
				elseif t.kubbSpinHold < 1 and b.dig > 0 then
					-- a kubb's spin about its long axis is held by kubbSpinHold of the
					-- plug only, the rest of its turn by all of it: as one vector the
					-- plug stopped a lying kubb's roll in the step it began
					local ux, uy, uz = b.r13, b.r23, b.r33
					local wx, wy, wz = b.wx, b.wy, b.wz
					local wu = wx * ux + wy * uy + wz * uz
					b.wx, b.wy, b.wz = wx - wu * ux, wy - wu * uy, wz - wu * uz
					rollResist(b, b.dig, gi)
					local i11, i12, i13, i22, i23, i33 = b.i11, b.i12, b.i13, b.i22, b.i23, b.i33
					local L = t.kubbSpinHold * b.dig * gi
					if wu > 1e-9 or wu < -1e-9 then
						local ix = i11 * ux + i12 * uy + i13 * uz
						local iy = i12 * ux + i22 * uy + i23 * uz
						local iz = i13 * ux + i23 * uy + i33 * uz
						local stop = wu / (ux * ix + uy * iy + uz * iz)
						if stop < 0 then stop = -stop end
						if L > stop then L = stop end
						if wu < 0 then L = -L end
						local kx, ky, kz = wu * ux - L * ix, wu * uy - L * iy, wu * uz - L * iz
						b.wx, b.wy, b.wz = b.wx + kx, b.wy + ky, b.wz + kz
					end
				else
					rollResist(b, b.dig, gi)
				end
				-- (foam) a box's edge sunk into a soft surface: a lever under the push as the
				-- turf feels it (`load`), as the baton's roll above
				local boxRoll = surf.boxRoll
				if boxRoll and b.shape ~= 2 then rollResist(b, boxRoll, load) end
				local tex = surf.texture
				if tex then
					local continuous = t.supportDrag > 0
					local r33 = b.r33
					if r33 < 0 then r33 = -r33 end
					local hd = tex.hold
					if hd and b.shape == 1 and (continuous or r33 > COS_END) then
						-- the grid's hold on a standing kubb's rocking (a rate on its
						-- turn about the level axes, by how hard it presses)
						local share = load / (b.m * g * dt)
						if share > 1 then share = 1 end
						if continuous then share = share * DRAG.ends[i] end
						local f = 1 - hd * share * dt
						if f < 0 then f = 0 end
						if continuous then
							-- Solve for the horizontal angular impulse that reduces
							-- rocking by this fraction. With tilted inertia, fixing wz
							-- would also torque the vertical axis and can add energy.
							local s = (f - 1) / (b.i11 * b.i22 - b.i12 * b.i12)
							local tx = (b.i22 * b.wx - b.i12 * b.wy) * s
							local ty = (b.i11 * b.wy - b.i12 * b.wx) * s
							b.wz = b.wz + b.i13 * tx + b.i23 * ty
						end
						b.wx, b.wy = b.wx * f, b.wy * f
					end
					local vx, vy = b.vx, b.vy
					local v2 = vx * vx + vy * vy
					if continuous then
						if DRAG.ends[i] < 1 and (tex.drag > 0 or tex.grip > 0 or tex.plough) then
							local rate = tex.drag
							if PATCHES then
								local _, th = groundStuff(PATCHES, b.x, b.y)
								rate = rate * (1 + surf.field.dragVar * th)
							end
							DRAG.apply(b, i, tex, rate, gi, dt, g)
						end
					elseif v2 > 1e-8 then
						if r33 > COS_END then
							-- a piece standing on an end and sliding on snow (a kubb, the
							-- king, a baton): its foot sinks into the snow and ploughs it,
							-- a resistance at the foot against the slip of the point under
							-- its centre, no more than footMu times the ground's push this
							-- step (Coulomb, like the corners' friction) and never past
							-- stopping the slip, so it slows the piece and tips it the way
							-- it is going. Elsewhere the friction at the foot alone tips a
							-- piece sliding on an end (a baton's trip, a spin added with
							-- nothing pushed back, went 2026-11-16)
							local fm = tex.footMu
							if fm then
								local h = b.z
								local wx, wy = b.wx, b.wy
								local sx, sy = vx - h * wy, vy + h * wx
								local s2 = sx * sx + sy * sy
								if s2 > tex.footSpeed * tex.footSpeed then
									local im = b.im
									local jx = -sx / (im + h * h * b.i22)
									local jy = -sy / (im + h * h * b.i11)
									local j2 = jx * jx + jy * jy
									local cap = fm * gi
									if j2 > cap * cap then
										local f = cap / sqrt(j2)
										jx, jy = jx * f, jy * f
									end
									-- r = (0, 0, -h): r x J = (h jy, -h jx, 0)
									local tx, ty = h * jy, -h * jx
									b.vx, b.vy = vx + im * jx, vy + im * jy
									b.wx = wx + b.i11 * tx + b.i12 * ty
									b.wy = wy + b.i12 * tx + b.i22 * ty
									b.wz = b.wz + b.i13 * tx + b.i23 * ty
								end
							end
						elseif b.shape == 2 or r33 < 0.5 then
							-- a baton or a lying piece on grass: the blades hold it,
							-- harder once it is slow, so it stops instead of creeping
							-- (in snow, harder the farther it has ploughed)
							-- (in proportion to how hard it presses: its full weight on
							-- the ground gives the rates in full, a baton propped on a
							-- kubb with one end in the grass less; a harder push, a
							-- landing or a pivot, is the corners' friction's, not more)
							local f = tex.drag
							if PATCHES then
								-- (tune.ground) thicker turf holds harder, thinner less
								local _, th = groundStuff(PATCHES, b.x, b.y)
								f = f * (1 + surf.field.dragVar * th)
							end
							if v2 < tex.gripSpeed * tex.gripSpeed then f = f + tex.grip end
							local pl = tex.plough
							if pl then
								local d = b.plough + sqrt(v2) * dt
								b.plough = d
								f = f + pl * d
							end
							local share = load / (b.m * g * dt)
							if share > 1 then share = 1 end
							f = 1 - f * share * dt
							if f < 0 then f = 0 end
							b.vx, b.vy = vx * f, vy * f
							b.wx, b.wy, b.wz = b.wx * f, b.wy * f, b.wz * f
						end
					end
				end
			end
			-- a baton resting on other pieces: their rolling resistance (pairRoll), from
			-- a resting push, never more than its weight's this step (a blow is not a brake)
			if b.rrStamp == stamp then
				local imp, wt = b.rrImp, b.m * g * dt
				if imp > wt then imp = wt end
				rollResist(b, t.pairRoll, imp)
			end
			if b.dig > 0 then decayDig(b, t, dt, surf, gi) end
			local r33 = b.r33
			if b.shape == 1 and not b.toppled and r33 <= sinTopple and r33 >= -sinTopple then b.toppled = true; b.toppleT = w.time end
			if b.seated then
				-- (tune.seatHold) the turf lets the base go for good once it has slid or lifted
				local s, hz = b.seatS, b.hz
				local ex, ey = b.x - s * hz * b.r13 - b.seatX, b.y - s * hz * b.r23 - b.seatY
				local ez = b.z - s * hz * r33 - b.seatZ
				local sl = t.seatSlide
				if b.toppled or ex * ex + ey * ey > sl * sl or ez > t.seatLift then b.seated = false end
			end
			local x, y = b.x, b.y
			if x > half + om or x < -(half + om) or y < -om or y > len + om then b.leftPitch = true end
			local vx, vy, vz, wx, wy, wz = b.vx, b.vy, b.vz, b.wx, b.wy, b.wz
			-- held up: by the ground, by a sleeping or static piece, or by an
			-- awake piece that is itself held up that way (a kubb lying on a
			-- kubb never touches the ground; Physics fuzz, 2026-11-16)
			local held = gi > 0 or b.restStep == stamp
			if t.supportGraph > 0 then
				held = gi > 0 or b.supportStep == stamp
			elseif not held and b.propStep == stamp then
				local p = b.propBy
				held = not p.awake or p.groundImpulse > 0 or p.restStep == stamp
			end
			local slow = vx * vx + vy * vy + vz * vz < sleepLin2 and wx * wx + wy * wy + wz * wz < sleepAng2
			local groundBox = b.shape == 1 and b.restStep ~= stamp and b.propStep ~= stamp
			if slow and held and groundBox and not PITCH then slow = boxFlat(b, t.flatTol) end
			if slow and held then
				local st = b.sleepTime + dt
				b.sleepTime = st
				-- an awake piece it presses on that is still settling holds it
				-- awake until both are ready, so they sleep in the same step: one
				-- that slept first left the other its weight's worth of warm
				-- started push from the ground, which kicked it and woke the
				-- sleeper again (a leaner woke 20 times, 1:14364)
				local ready = st >= sleepTime
				-- (tune.ground) on the pitch: held up by what carries it (supported), checked every
				-- step once slow long enough
				if ready and PITCH and groundBox then ready = supported(b, nPair, slop) end
				-- With pressure-based contacts a zero timer is a loaded
				-- neighbor still moving, not the absence of a neighbor.
				if ready and b.mateStep == stamp and (pressure or b.mateMin > 0)
					and b.mateMin + dt < sleepTime then ready = false end
				if ready then
					epoch = epoch + 1
					b.awake = false
					if ISL then b.runNow = -2 end   -- (tune.islands) woken again, it starts afresh
					b.vx, b.vy, b.vz, b.wx, b.wy, b.wz = 0, 0, 0, 0, 0, 0
					b.dig = 0
					-- the leaner rule: a piece that comes to rest propped on another is
					-- down if it would fall with the prop taken away
					if b.shape == 1 and not b.toppled and body.wouldFall(b) then b.toppled = true; b.toppleT = w.time end
				end
			else
				b.sleepTime = 0
			end
		end
	end
	if P then local now = pc(); P.tail = P.tail + now - pt end
end

-- At speed, the speculative normal, lever arm and friction can come
-- from a pose a millimetre or more before contact. A sliding rounded
-- shoulder can turn appreciably in that distance. Advance both pieces
-- to just short of the earliest closing feature, then rebuild the
-- contacts from the new poses. This predicts a boundary only. It never
-- supplies an impulse or wakes either block.
function DRAG.blockArrival(a, b, h, margin, threshold)
	local dx, dy, dz = a.x-b.x, a.y-b.y, a.z-b.z
	local reach = a.radius + b.radius + margin
	if dx*dx + dy*dy + dz*dz >= reach*reach then return h end
	C.n = 0
	boxBox(a, b, margin)
	if C.n == 0 then return h end
	-- The generator ring is a chord approximation to the inset curve.
	-- Stop one sagitta short. A finer cut than the surface resolution
	-- would only make tiny, ill-conditioned substeps.
	local slack = max(a.sideRadius-a.endRadius, b.sideRadius-b.endRadius)
		* (1 - cos(math.pi / (4 * tw.piece.segments)))
	local cut = h
	for k = 1, C.n do
		local x, y, z = cPx[k]-a.x, cPy[k]-a.y, cPz[k]-a.z
		local u, v, w = cPx[k]-b.x, cPy[k]-b.y, cPz[k]-b.z
		local vx = a.vx + a.wy*z - a.wz*y - b.vx - b.wy*w + b.wz*v
		local vy = a.vy + a.wz*x - a.wx*z - b.vy - b.wz*u + b.wx*w
		local vz = a.vz + a.wx*y - a.wy*x - b.vz - b.wx*v + b.wy*u
		local speed = -(vx*cNx[k] + vy*cNy[k] + vz*cNz[k])
		if speed > threshold and cSep[k] <= speed*h then
			if cSep[k] <= 2*slack then return h end
			cut = min(cut, (cSep[k]-slack) / speed)
		end
	end
	return cut
end

-- A fast approach can cross two corners in the same step. If their
-- unforced arrivals are distinct, place one boundary between them so
-- pressure at the first point can change the second point's approach.
function DRAG.boundary(bodies, nb, h, g, t)
	local split, fast = h, false
	for i = 1, nb do
		local b = bodies[i]
		b.contactCut = h
		local moving = b.isle == ISLE and b.awake and b.sideRadius
		if t.blockSplit > 0 then
			SPD[i] = 0
			if moving then
				SPD[i] = sqrt(b.vx*b.vx + b.vy*b.vy + b.vz*b.vz) + g*h
					+ sqrt(b.wx*b.wx + b.wy*b.wy + b.wz*b.wz)*b.radius
				if 2*SPD[i] > t.restitutionSpeed then fast = true end
			end
		end
		if t.groundSplit > 0 and moving and b.groundImpulse <= 0 then
			local w2 = b.wx * b.wx + b.wy * b.wy + b.wz * b.wz
			local reach = (sqrt(w2) * b.radius - b.vz + g * h) * h
			if reach > 0 then
				local z = body.lowestZ(b)
				if z > 0 and z <= reach then
					C.n = 0
					groundBox(b, reach)
					local first, second, v1, v2 = h, h, 0, 0
					for k = 1, C.n do
						local close = -b.vz - b.wx * (cPy[k] - b.y) + b.wy * (cPx[k] - b.x)
						if close > t.restitutionSpeed and cSep[k] > 0 then
							-- gap = speed * time + g * time^2 / 2
							local time = 2 * cSep[k] / (close + sqrt(close * close + 2 * g * cSep[k]))
							if time < first then
								first, second, v1, v2 = time, first, close, v1
							elseif time < second then
								second, v2 = time, close
							end
						end
					end
					-- Advance just past the first arrival by the estimated
					-- second-order position error from rotation and discrete
					-- gravity. Keep indistinguishable arrivals together.
					local errorZ = 0.5 * (g + w2 * b.radius) * h * h
					if second < h and (second - first) * min(v1, v2) > 2 * errorZ then
						local when = first + errorZ / v1
						b.contactCut = when
						if when < split then split = when end
					end
				end
			end
		end
	end
	if fast then
		-- Use solver body order, including a moving block behind a
		-- sleeper. splitStep propagates the cut to their whole group.
		for i = 1, nb-1 do
			local a = bodies[i]
			if a.sideRadius and not a.static then
				for j = i+1, nb do
					local b = bodies[j]
					local speed = SPD[i] + SPD[j]
					if b.sideRadius and not b.static and speed > t.restitutionSpeed then
						local cut = DRAG.blockArrival(a, b, h, speed*h, t.restitutionSpeed)
						if cut < h then
							a.contactCut, b.contactCut = min(cut,a.contactCut), min(cut,b.contactCut)
							split = min(split,cut)
						end
					end
				end
			end
		end
	end
	return split
end

-- Independent impacts can need different cuts. Only on a split,
-- propagate the earliest boundary among bodies that could reach each
-- other in h, including sleepers that a contact could wake. A fixed pin
-- cannot transmit motion. Distant bodies retain their own step size.
DRAG.cuts = {}
function DRAG.splitStep(w, t, h, g, P)
	local bodies, nb = w.bodies, w.n
	for i = 1, nb do
		local b = bodies[i]
		local v = 0
		if b.awake then
			v = sqrt(b.vx*b.vx+b.vy*b.vy+b.vz*b.vz) + g*h
				+ sqrt(b.wx*b.wx+b.wy*b.wy+b.wz*b.wz)*b.radius
		end
		b.splitReach = b.radius + v*h
	end
	local changed = true
	while changed do
		changed = false
		for i = 1, nb do
			local a = bodies[i]
			if not a.static then
				for j = i+1, nb do
					local b = bodies[j]
					if not b.static and a.contactCut ~= b.contactCut then
						local d = a.splitReach + b.splitReach + t.margin
						local x,y,z = a.x-b.x, a.y-b.y, a.z-b.z
						if x*x+y*y+z*z < d*d then
							local first = min(a.contactCut,b.contactCut)
							a.contactCut,b.contactCut,changed = first,first,true
						end
					end
				end
			end
		end
	end
	-- Run the first parts at the same start time. Resume each at its
	-- boundary in time order. At most one split per connected set.
	local start, awake, contacts, resumed = w.time, 0, 0, 0
	local cuts = DRAG.cuts
	for i = #cuts, 1, -1 do cuts[i] = nil end
	for i = 1, nb do
		local b = bodies[i]
		if b.awake and b.isle == ISLE then
			local j = 1
			while cuts[j] and cuts[j] < b.contactCut do j = j+1 end
			if cuts[j] ~= b.contactCut then table.insert(cuts,j,b.contactCut) end
		end
	end
	for _,cut in ipairs(cuts) do
		collide.dt = cut
		w.runs, w.time = w.runs+1, start
		run(w, t, cut, w.runs, P, cut)
		awake, contacts = awake+w.awakeCount, contacts+w.contacts
		if cut == h then resumed = w.awakeCount end
	end
	for _,cut in ipairs(cuts) do
		if cut < h then
			collide.dt = h-cut
			w.runs, w.time = w.runs+1, start+cut
			run(w, t, h-cut, w.runs, P, cut)
			resumed, contacts = resumed+w.awakeCount, contacts+w.contacts
		end
	end
	collide.dt = h
	w.awakeCount, w.contacts, w.time = max(awake,resumed), contacts, start+h
end

-- (tune.islands) The step with islands: the island (every awake piece within reach of
-- another piece, sleeping or awake or a stake: the pair loop's own test, the bounding
-- spheres apart by less than the margin and what both can close in the step) in
-- tune.islands substeps of dt / n, then the rest (awake pieces alone, on the ground or in
-- the air) in one run of dt. A pair contact is warm started from the same contact (its
-- feature, core/collide C.feat) in its A's last run, a ground contact from its slot's, each
-- scaled to the run's length. Why (docs/notes/physics.md "The real pieces"): inside one
-- step of 1/240 s a blow does not travel kubb to kubb (a contact whose approach begins
-- inside the step has none when it begins, and its margin is from the speeds before the
-- solve), so a touching column moved as a block; in substeps each face meets its approach
-- within a substep. And a touch then falls within dt / n of where it truly falls.
local function islandStep(w, t, P)
	local dt, g = t.dt, w.law and w.law.g or t.g
	local bodies, nb = w.bodies, w.n
	if not w.runs then w.runs = w.steps end
	ISLE = ISLE + 1
	local tm = t.margin
	for i = 1, nb do
		local b = bodies[i]
		if b.awake then
			local vx, vy, vz, wx, wy, wz = b.vx, b.vy, b.vz, b.wx, b.wy, b.wz
			SPD[i] = sqrt(vx * vx + vy * vy + vz * vz) + g * dt + sqrt(wx * wx + wy * wy + wz * wz) * b.radius
		else
			SPD[i] = 0
		end
	end
	local island, rest = false, false
	local fast = 0
	for i = 1, nb do
		local b = bodies[i]
		if b.awake then
			local near = false
			local x, y, z, r, s = b.x, b.y, b.z, b.radius, SPD[i]
			for j = 1, nb do
				if j ~= i then
					local c = bodies[j]
					local dx, dy, dz = x - c.x, y - c.y, z - c.z
					local reach = r + c.radius + tm + (s + SPD[j]) * dt
					if dx * dx + dy * dy + dz * dz < reach * reach
						and (not c.fixture or nearFixture(c, dx, dy, dz, r + tm + s * dt)) then near = true break end
				end
			end
			-- The ground is also a potential collision partner. An
			-- unrelated sleeper nearby used to give a landing eight
			-- times the resolution of the same throw in an empty field.
			-- Use the same point-speed bound as for moving wood.
			if not near and t.groundSub > 0 and body.lowestZ(b) <= tm + s * dt then near = true end
			if near then
				b.isle = ISLE; island = true
				if s > fast then fast = s end
			else
				rest = true
			end
		end
	end
	local t0 = w.time
	local awake, contacts = 0, 0
	ISL, DEADOK = true, true
	if island then
		local n = t.islands
		if fast < t.islandSpeed then n = 1 end
		local sub = t.islandSub
		if sub > 0 then
			local m = ceil(fast / sub)
			if m < n then n = m end
			if n < 1 then n = 1 end
		end
		local h = dt / n
		SEL = 1
		collide.dt = h
		for s = 1, n do
			w.time = t0 + (s - 1) * h
			if (t.groundSplit > 0 or t.blockSplit > 0) and DRAG.boundary(bodies, nb, h, g, t) < h then
				DRAG.splitStep(w, t, h, g, P)
			else
				w.runs = w.runs + 1
				run(w, t, h, w.runs, P)
			end
			if w.awakeCount > awake then awake = w.awakeCount end
			contacts = contacts + w.contacts
		end
	end
	local na = awake
	if rest or not island then
		SEL = island and 2 or 0
		collide.dt = dt
		w.runs = w.runs + 1
		w.time = t0
		run(w, t, dt, w.runs, P)
		na = na + w.awakeCount
		contacts = contacts + w.contacts
	end
	SEL, ISL = 0, false
	w.time = t0 + dt
	w.steps = w.steps + 1
	w.awakeCount, w.contacts = na, contacts
	return w
end

function world.step(w)
	local t = world.tune
	AT_ON, RS_IN = t.atTouch > 0, t.restitutionSpeed
	local P = world.prof
	if world.loneFlight then
		if w.loneEpoch ~= epoch then loneRefresh(w) end
		local b = w.lone
		if b and loneStep(w, b, t, P) then
			if t.islands > 0 then b.runNow = -2 end   -- (tune.islands) off the ground: nothing to warm start
			return w
		end
	end
	if t.islands > 0 then
		WARMP = t.islandWarm > 0
		return islandStep(w, t, P)
	end
	collide.dt = t.dt
	run(w, t, t.dt, w.steps, P)
	return w
end


local function hasAwakeBody(w)
	-- the body found awake last time is the likely one (the projectile is
	-- added last, so the plain scan would walk past every sleeper first)
	local bodies = w.bodies
	local h = w.awakeHint
	if h and bodies[h] and bodies[h].awake then return true end
	for i = 1, w.n do
		if bodies[i].awake then
			w.awakeHint = i
			return true
		end
	end
	return false
end

-- A fall over the same distance takes time proportional to 1/sqrt(g).
-- Give low-gravity throws the same number of fall times. This only
-- extends the outer safety limit. Sleep and all forces are unchanged.
function world.timeLimit(w)
	local t = world.tune
	if t.gravityClock == 1 and w.law and w.law.g and w.law.g > 0 and w.law.g < t.g then
		return t.maxTime * sqrt(t.g / w.law.g)
	end
	return t.maxTime
end

-- The same tolerance at a partial-run boundary and at the simulation deadline
-- accounts for the accumulated rounding of the fixed time step.
local timeEpsilon = 1e-9
function world.completion(w)
	if not hasAwakeBody(w) then return "rest" end
	if w.time >= world.timeLimit(w) - timeEpsilon then return "deadline" end
end

-- Existing callers stop at either terminal condition.
function world.isAtRest(w)
	return world.completion(w) ~= nil
end

-- Step until at rest or for at most `seconds` more.
function world.run(w, seconds)
	local stop = w.time + (seconds or world.timeLimit(w))
	while not world.isAtRest(w) and w.time < stop - timeEpsilon do world.step(w) end
	return w
end

-- Is the center outside the pitch (beyond tune.outMargin)?
function world.outside(x, y)
	local t = world.tune
	return abs(x) > t.pitchHalfWidth + t.outMargin or y < -t.outMargin or y > t.pitchLength + t.outMargin
end

-- The outcome of the throw:
--   completion            "rest" or "deadline" when finished, nil during flight
--   time, steps           simulated time and steps
--   touched               ids of bodies something touched (the projectile included)
--   stakesTouched         ids of stakes something touched (stake1 .. stake6, core/pitch order)
--   toppled               ids of kubbs and kings that toppled in this throw
--   kingToppled           true if a king toppled
--   outNotToppled         ids of kubbs that ended outside the pitch without toppling
--   bodies[id]            {kind, x, y, z, qw, qx, qy, qz, toppled, touched, out, leftPitch}
--   firstContact, firstHit  the projectile's first contact (any) and first body hit
function world.result(w)
	local r = {
		time = w.time, steps = w.steps, completion = world.completion(w),
		touched = {}, toppled = {}, outNotToppled = {}, kingToppled = false,
		stakesTouched = {},
		bodies = {},
		firstContact = w.firstContact, firstHit = w.firstHit,
	}
	for i = 1, w.n do
		local b = w.bodies[i]
		-- a piece still moving when the throw ran out of time gets the leaner rule here
		if b.shape == 1 and not b.static and not b.toppled and body.wouldFall(b) then b.toppled = true; b.toppleT = w.time end
		local out = world.outside(b.x, b.y)
		r.bodies[b.id] = {
			kind = b.kind, x = b.x, y = b.y, z = b.z, qw = b.qw, qx = b.qx, qy = b.qy, qz = b.qz,
			toppled = b.toppled, touched = b.touched, out = out, leftPitch = b.leftPitch,
		}
		if world.tune.seatHistory > 0 and b.kind == "kubb" then
			-- nil means a new placement. A loose or thrown piece has no
			-- anchor, even if it came to rest on an end.
			r.bodies[b.id].seatAnchor = b.seated and {x=b.seatX,y=b.seatY,z=b.seatZ} or false
		end
		if b.touched then
			if b.kind == "stake" then r.stakesTouched[#r.stakesTouched + 1] = b.id
			elseif not b.static then r.touched[#r.touched + 1] = b.id end
		end
		if b.shape == 1 and b.toppled and not b.wasToppled and b ~= w.projectile then
			r.toppled[#r.toppled + 1] = b.id
			if b.kind == "king" then r.kingToppled = true end
		end
		if b.shape == 1 and not b.static and out and not b.toppled and b ~= w.projectile then
			r.outNotToppled[#r.outNotToppled + 1] = b.id
		end
	end
	return r
end

-- Total energy (kinetic + potential) of all moving bodies, J.
function world.energy(w)
	local e = 0
	for i = 1, w.n do
		local b = w.bodies[i]
		if not b.static then e = e + body.energy(b, w.law and w.law.g or world.tune.g) end
	end
	return e
end

tw.world = world
