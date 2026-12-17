-- The computer thrower (DESIGN.md section 4: "the computer throws the same
-- way: it plans a target and an arc and makes a swing with mistakes in it").
-- For a match setup (core/match) it does what a player does: Choose (core/cpu, on
-- what core/read sees; docs/notes/computer-player.md) picks a target, a stance line
-- and an arc (tw.plan.arcFor), and this file is the hand: it stands behind the target
-- (tw.plan.stance), solves the plan at a throw level (tw.plan.solve), then makes a
-- synthetic swing (the fields core/swing measures at a release) with seeded mistakes
-- in it, and tw.plan.launch turns that swing into the launch. Its tune holds Read's
-- and Choose's numbers too. Self-tests, headless physics matches
-- (tools/physmatch.lua) and the Playdate opponent use it. Pure Lua: no playdate.*.
--
--   local r = autothrow.rng(seed)
--   local a = autothrow.choose(setup, r [, scale [, level]])
--   -- a = { x, y, swivel, loftDeg, speed, tumbleRate, tilt, legal,
--   --       plan  = the solve (tx, ty, back, release, powerLo/Hi, releaseLo/Hi, ...),
--   --       swing = the synthetic swing (back, releaseAngle, flickDps, flickFrac,
--   --               smoothness, shake, pull, how),
--   --       launch = tw.plan.launch's table (verdicts powerV, releaseV, steady),
--   --       drill = for a kubb: { markerX, markerY (from lineY), noseDown, rollLand,
--   --               spin, wobble, scatter } (world.launchDrill's arguments) }
--   autothrow.launch(w, s, a)  -- puts the throw into world w (core/world)
import "core/tw"
import "core/flight"
import "core/swing"
import "core/throwplan"
import "core/world"

local flight, swing, plan, world = tw.flight, tw.swing, tw.plan, tw.world

local autothrow = {}

autothrow.tune = {
	sharedHand = 0, -- all computer throws use the Standard meter and full timed stroke
	level = "club",          -- the throw level it solves at (tw.plan.levels) when none is given
	-- the swing's mistakes times this at each level (autothrow.cpuLevel); pro is
	-- the recorded tournament games (Jamie, 2026-11-17), club and beginner below it.
	-- Beginner 1.6 until 0.13: then it cleared 88% of its fields against beginner's
	-- reference 35 to 55 and a newcomer on the person's meter won 3 games in 100; at
	-- 2.2 it clears about half and the newcomer wins about 52 (docs/notes/gym.md
	-- "The person's meter"). Club 1.3 until 1.3.0: then the recorded people on the honest
	-- Standard meter won 20 games in 100 against it; at 1.5 (and club's tumbleSd 0.08) they
	-- win about 40 (docs/notes/computer-player.md "Club against a typical player"). 1.5 is
	-- the most club can take: a steady swing's shake then reaches 0.33, a 30-degree tilt, so
	-- past it the swing helicopters (1.8: 19% of its batons illegal)
	drillSpin = 1,           -- taps of axial spin on every drill, to steady the flight: what a
	                         -- thrower's hand does, not a thing a level's name decides (until
	                         -- 0.10: beginner 0, club 1, pro 2). One tap is the least that holds
	                         -- the nose to the touch; the levels differ by their swings' mistakes
	swingScale = { beginner = 2.2, club = 1.5, pro = 1 },
	-- the king shot (0.18.0): one throw from the baseline that ends the game, or loses it
	-- when it fells a kubb with it (II.B), under the most pressure of any. Its swing's
	-- mistakes and its nerves are the level's times kingScale, set in the Gym so each
	-- level's king shots sit in its row (docs/reference/play-levels.json g.kingHit;
	-- docs/notes/gym.md "The king shot"). The computer throws it on the line before
	-- (plan.sharedArcFor), whatever field.drive says
	kingScale = { beginner = 1.4, club = 1.6, pro = 1.3 },
	batonShort = 0,          -- m the baton's target is short of the kubb's center: none, the
	                         -- center, where a player's target snaps (measured 2026-11-15 with
	                         -- the plan's arcs: a clean baton landing up to 0.2 m past the
	                         -- center hits most often at 2 to 8 m; aimed 0.15 short, a 2 m
	                         -- baton at a field kubb hit a quarter of the time)
	minRange = 0.25,         -- m: never stands nearer its target than this, even with the
	                         -- advantage line further up. 2.0 until 0.9 (a slow lofted
	                         -- baton under 2 m hit 2 to 7 in 40); since 0.8.0 a short throw
	                         -- is the person's low hard point-blank one (flight.handAt), so
	                         -- it stands on the line: a kubb a step away toppled 90% /
	                         -- 97% / 98% at 0.5 m (beginner / club / pro), 52% / 67% / 77%
	                         -- from the old 2 m (tools/pointblank.lua --cpu 300). 0.25 is the
	                         -- nearest the point-blank throw is measured at
	halfWidth = 2.4,         -- m: the stance stays inside the throwing line's ends (the stakes)
	-- The basket (Jamie, 2026-11-14; "basket" is the right term): real
	-- throwers put their kubbs in one of the two corners of the far half
	-- nearest the centre line, by a sideline,
	-- so a kubb that runs goes out (a rethrow) rather than somewhere bad. A
	-- turn's kubbs go to the corner that already has more field kubbs in it
	-- (either when it is a tie), so they group. The kubb is drilled to rest there.
	basketX = 1.9,           -- m from the middle: just inside the sideline's middle stake
	basketY = 4.75,          -- m from the baseline (view y): just past the centre line
	basketNear = 1.5,        -- m: field kubbs within this of a basket count for it
	inkastSkipOut = 1,       -- 1 (1.2.0): the inkast reads leave out a kubb that is out for now
	                         -- (core/read inNow); 0: every kubb on the pitch counts, as in 1.1
	-- The spot (2026-11-16): a kubb drilled onto one already lying in the
	-- basket lands on it and skips a metre away, so each kubb goes beside
	-- the group instead: the clear spot nearest the basket on a small grid.
	spotStepX = 0.12,        -- m between spots across (a kubb's width and a gap)
	spotStepY = 0.16,        -- m between spots along the throw (a kubb's length and a finger)
	spotCols = 3,            -- spots tried this many steps either side of the basket ...
	spotRows = 4,            -- ... and this many short of it and past it
	spotClearX = 0.11,       -- m: a spot is taken when a kubb's centre is within this across ...
	spotClearY = 0.15,       -- ... and this along (an ellipse: kubbs lie along the throw)
	spotLane = 0.10,         -- m: half the width of the lane the kubb comes down in
	spotShortLying = 0.12,   -- m: a lying kubb this far short of the spot in its lane is in the way
	                         -- (at least: a drill lands short of its spot by its run on,
	                         -- drill.slideFor, and a lying kubb that far short is in the way too) ...
	spotShortStanding = 0.6, -- ... a standing one this far
	spotCostY = 0.1,         -- how much a step along counts against a step across: low, so the
	                         -- kubbs go in one line along the throw, where a baton takes two ...
	-- Jamie, 2026-11-16: "trying to build lines is exactly what drillers do. You
	-- either, if you have 2 or 3, you would build a line. If you have more than that,
	-- you build a big cluster."
	clusterFrom = 4,         -- ... with this many kubbs or more to throw in the turn ...
	spotCostYCluster = 1,    -- ... a step along counts as much as one across: the spots pack round
	                         -- the first kubbs in a cluster
	spotMinY = 4.05,         -- m from the baseline: no spot nearer the centre line than this
	spotMaxX = 2.2,          -- m from the middle: no spot nearer the sideline than this
	into = 1,                -- 1: aim a later kubb into the group (core/cpu intoSpot) before the clear spots; 0: the clear spots only
	intoShort = 0.03,        -- m from a lying kubb's near face to where the drill is aimed to rest
	-- How far off a throw goes, and how much more off a long one goes, is
	-- the shared nerves model (tw.plan.tune "Nerves"), the same for the
	-- player; this file only adds the computer's swing below. The computer
	-- drills its kubbs closer than it throws batons (drillScale).
	-- The lane (2026-11-16): a baton takes two kubbs when one stands behind
	-- the other along its flight, so it aims down the lane with the most
	-- field kubbs in it, at the front one.
	laneHalf = 0.07,         -- m: kubbs within this across of the front one are in its lane ...
	laneDeep = 0.6,          -- ... and within this behind it
	-- field.line's lane along the true line (read.lineLane, 0.12.0)
	lineLevel = 0.04,        -- m: a kubb in the lane less than this nearer the stance than the
	                         -- front kubb is level with it, not in front of it
	lineKing = 0.2,          -- m across the line: a king this near the baton's path ...
	lineKingPast = 1.0,      -- ... from the stance to this far beyond the front kubb rules a stance out
	lineOwn = 0.3,           -- m: a field kubb of the thrower's own half this near the path (or
	                         -- the stance) rules it out: a baton that touches one is forfeit
	-- The inkast by level (0.11; Jamie, 2026-11-21: the inkast is where the levels
	-- differ most. A beginner tosses the kubbs out with no group; a club player knows
	-- the technique but controls it less; a pro's kubbs lie touching). spin: taps,
	-- toward the sideline (the spin steadies the flight and, on a dead landing, rolls
	-- the kubb in: world.tune deadLanding); hand: the swing's mistakes against a
	-- baton's (the level's swingScale is not applied to a drill); group: 0 throws every
	-- kubb at the basket itself, 1 rests each beside the kubbs already lying
	-- (cpu.spot); row: with group, 1 lays them flank to flank in a row
	-- (rowStep apart), 0 picks a clear spot from the grid as 0.10 did. How steady
	-- the release is comes from the level too (plan.levels' drillScatter). basketY
	-- (1.2.0; Jamie, 2026-11-26: the computer drilled "a couple meters back from the
	-- midline. That isn't what real players do"): how far from the baseline the level's
	-- basket lies, for its spot; nil is basketY above. Club a safe step past the centre
	-- line, pro pushed to it (docs/reference/play-levels.json inkast-spot): a kubb that
	-- runs short is thrown again (II.C.4), and real pro inkasts rethrow one kubb in seven.
	-- rowCap (1.3.0; inkast.first, inkast.roll): 1 aims a later kubb of a row (core/cpu
	-- rowDepth; not a pro column) no deeper than rowPast past the level's basket, so one kubb that ran on is the backstop the next rolls into instead of the
	-- depth the next one copies; 0 aims it level with the kubb it goes beside, as 1.2 did,
	-- and every overshoot adds to the last (an owner's club inkast rested 5.21, 5.43, 5.77
	-- and 6.23 m from the baseline, the centre line at 4). On since 1.3.0 (Gym 300 seeds:
	-- the club computer with it beats club without 60.6%, and its kubbs rest past the
	-- centre line p90 0.86 m against 1.25; docs/notes/computer-player.md "The row's depth").
	-- Pro lays columns (cpu.tune.depth), which this does not reach.
	inkast = {
		beginner = { spin = 0, hand = 0.5, group = 0, row = 0 },
		club = { spin = 1, hand = 0.26, group = 1, row = 1, basketY = 4.45, rowCap = 1, rowPast = 0.15 },
		-- Grass, six or seven. The faithful hand opts in (tune/faithfulplan).
		pro = { corner = 0, spin = 1, hand = 0.06, group = 1, row = 1, basketY = 4.3, rowCap = 1, rowPast = 0.15 },
	},
	rowStep = 0.075,         -- m across between kubbs lying flank to flank in a row
	drillScale = 0.2,        -- a drilled kubb's swing mistakes are this much of a baton's, for a
	                         -- level inkast does not name
	-- The synthetic swing: the mistakes, each multiplied by choose's scale.
	-- Halved 2026-11-16 when the nerves took over most of the miss (they
	-- were 5, 9 and 0.44 when the swing was the only error).
	backSd = 2.5,            -- degrees sd of the backswing about the power target's center
	releaseSd = 4.5,         -- degrees sd of where the crank stops about the release target's center
	flickDps = { 1050, 1400 }, -- deg/s: a strong flick (swing.tune.fullFlickDps and over: all the power)
	softChance = 0.05,       -- chance the flick is not quite full ...
	softDps = { 850, 1000 }, -- ... and then this fast (flickFrac 0.85 to 1: short)
	shakeMax = 0.22,         -- a steady swing's shake is even between 0 and this (tw.plan.launch
	                         -- pulls the swivel and tilts the baton by it, and it widens the nerves)
	shakyChance = 0.015,     -- chance of a shaky swing ...
	shaky = { 0.25, 0.6 },   -- ... with this much shake (over about 0.44 a baton is a helicopter at club)
	-- The hand's tilt apart from its shake (built switched off 2026-11-28; switched on at every
	-- level in 1.7.0; docs/notes/computer-player.md "Rare helicopters"). Off (0), a baton's sideways
	-- tilt is the shake's (tw.plan.launch: shakeTiltDeg x the shake as it counts), so a level
	-- made weaker by its swingScale, and the king shot by its kingScale, tilts more, and past
	-- legalTiltDeg throws helicopters: up to 55% of beginner's king shots (the owner,
	-- owner-2026-11-28#s19: "Helicopters in general are very rare"; none in the 5,610 batons
	-- of the 150 real games). On (1), the shake still pulls the line and roughens the nerves
	-- and the turn as before, and the tilt is drawn on its own (tw.plan.launch's handTilt):
	-- a normal of sd apart.tiltSd degrees, and now and then (apart.heli, a share of batons,
	-- the same at the king) a botched release tilted apart.heliDeg degrees, a helicopter.
	-- The king shot's pressure (kingScale) widens the line and the length, never the tilt.
	-- apart holds every number the switch changes, so off is exactly 1.5's hand (kept for the
	-- Gym's side-against-side measurements: --set autothrow.tune.tiltApart=0).
	tiltApart = 1,
	apart = {
		swingScale = { beginner = 2.55, club = 1.6, pro = 1 },
		kingScale = { beginner = 1, club = 1.15, pro = 1.3 },
		-- the level's nerves (nervesDeg and nervesLen) and tumble's spread (tumbleSd) times these
		nerves = { beginner = 0.6, club = 1, pro = 1 },
		tumble = { beginner = 1, club = 1, pro = 1 },
		tiltSd = { beginner = 7, club = 5, pro = 3.5 },   -- degrees
		heli = { beginner = 0.015, club = 0.003, pro = 0.001 },
		heliDeg = { 32, 55 },   -- a helicopter's tilt, even between these (over legalTiltDeg)
	},
}

-- Park-Miller with a scrambled seed (as tools/thrower.lua): tw.plan.rng.
autothrow.rng = plan.rng

-- The launch speed that lands a baton's center at distance d (along the
-- throw) at this loft, through still air with its drag (flight.predict's
-- arc), up to the fastest throw the plan makes (the backswing's cap). Tools,
-- tests and core/bench aim with it.
function autothrow.speedFor(d, loftDeg, law)
	local hi = plan.speedFor(swing.tune.backswingMaxDeg)
	if d <= 0 then return 0.5 end
	local ft = flight.tune
	local v = flight.speedForCarry(d, math.rad(loftDeg), ft.handHeight, ft.dragK.baton, law)
	if v > hi then return hi end
	if v < 0.5 then return 0.5 end
	return v
end

-- The basket and the spot are Choose's (core/cpu, 0.11.1); these names stay for the
-- tools and tests that call them. autothrow.basket(s, r) -> -1 or 1 (draws from r on a
-- tie); autothrow.spot(s, side, ik) -> x, y.
function autothrow.basket(s, r)
	local side = tw.cpu.basket(s, r)
	return side
end

function autothrow.spot(s, side, ik)
	local x, y = tw.cpu.spot(s, side, ik)
	return x, y
end

-- Keep the taps on the same sample grid and inside the same bounds as
-- the clients. A zero-error diagnostic uses the precise bar centres.
local function timedTaps(out, back, stop, quantize)
	local precision, st = plan.tune.timedPrecision, swing.tune
	if quantize then
		back = math.floor(back * precision + 0.5) / precision
		stop = math.floor(stop * precision + 0.5) / precision
	end
	out.back = math.max(st.startBackDeg, math.min(plan.timedBackLimit(), back))
	out.releaseAngle = math.max(1, math.min(st.skyDeg - 1 / precision, stop))
	out.flickDps, out.flickFrac = st.fullFlickDps, 1
	out.smoothness, out.shake, out.cantDeg, out.how = 1, 0, 0, "stopped"
	return out
end

-- The swing a thrower makes at solution sol, with seeded mistakes scaled by
-- scale (0: the clean swing, every field on its target). Always draws the
-- same number of values from r. Fills and returns out: core/swing's result
-- fields (back, releaseAngle, flickDps, flickFrac, smoothness, shake, pull,
-- how = "stopped").
function autothrow.swing(sol, r, scale, out)
	local t, st = autothrow.tune, swing.tune
	out = out or {}
	local back = sol.back + r.normal(t.backSd) * scale
	local rel = sol.release + r.normal(t.releaseSd) * scale
	if t.sharedHand == 1 then
		-- Consume the two old flick and three shake draws. Keep the
		-- sixth for the direction of a badly tilted baton.
		for _ = 1, 5 do r.next() end
		out.pull = (r.next() < 0.5) and -1 or 1
		return timedTaps(out, back, rel, scale > 0)
	end
	if back > st.backswingMaxDeg then back = st.backswingMaxDeg end
	out.back = back
	if rel < 1 then rel = 1 elseif rel > st.skyDeg - 1 then rel = st.skyDeg - 1 end
	out.releaseAngle = rel
	-- the flick: strong, now and then not quite
	local soft = r.next() < t.softChance * scale
	local u = r.next()
	local dps
	if soft then dps = t.softDps[1] + (t.softDps[2] - t.softDps[1]) * u
	else dps = t.flickDps[1] + (t.flickDps[2] - t.flickDps[1]) * u end
	if scale <= 0 then dps = st.fullFlickDps end
	local f = (dps - st.swingStartDps) / (st.fullFlickDps - st.swingStartDps)
	if f < 0 then f = 0 elseif f > 1 then f = 1 end
	out.flickDps = dps
	out.flickFrac = st.minFlickFrac + (1 - st.minFlickFrac) * f
	-- the steadiness: mostly steady, now and then shaky
	local shaky = r.next() < t.shakyChance * scale
	local u2 = r.next()
	local shake = t.shakeMax * r.next() * scale
	if shaky then shake = t.shaky[1] + (t.shaky[2] - t.shaky[1]) * u2 end
	if shake > 1 then shake = 1 end
	out.shake, out.smoothness = shake, 1 - shake
	out.pull = (r.next() < 0.5) and -1 or 1
	out.how = "stopped"
	return out
end

-- The computer's level tables (2026-11-17). A level's gauge forgiveness
-- (powerHalf, releaseHalf, inGain, shakeGain, overGain) is there to help a
-- player's crank; the computer's swing has the same mistakes at every
-- level, so forgiving it more made club throw better than pro. So the
-- original computer throws on pro's gauge, with the named level's nerves and
-- tumble, and its swing's mistakes times tune.swingScale for the level. With
-- sharedHand only the errors come from here, never the gauge.
-- Pro is the recorded tournament games (Jamie, 2026-11-17). Made once.
local cpuLevels = {}
for name, lv in pairs(plan.levels) do
	local pro = plan.levels.pro
	cpuLevels[name] = { powerHalf = pro.powerHalf, releaseHalf = pro.releaseHalf, inGain = pro.inGain,
		shakeGain = pro.shakeGain, overGain = pro.overGain, nervesDeg = lv.nervesDeg,
		nervesLen = lv.nervesLen, tumbleTurns = lv.tumbleTurns, tumbleSd = lv.tumbleSd,
		drillScatter = lv.drillScatter,
		square = lv.square } -- the square arrival (1.5.0, plan.squareFor): the level's own
end
-- A level table with its nerves times k (the king shot). One table per level and k is
-- reused, and filled from the level on every call: the Gym serves each team's own nerves
-- through the same level table (tools/gym/versus.lua), so a copy made once would keep
-- whichever team threw at the king first.
local kingLevels = {}
local function kingLevel(lv, k)
	local byK = kingLevels[lv]
	if not byK then byK = {}; kingLevels[lv] = byK end
	local o = byK[k]
	if not o then o = {}; byK[k] = o end
	for key, v in pairs(lv) do o[key] = v end
	o.nervesDeg, o.nervesLen = lv.nervesDeg * k, lv.nervesLen * k
	return o
end

-- A level table with its nerves times kn and its tumble's spread times kt (the hand with
-- its tilt apart, tune.apart). One table per level, filled on every call, as kingLevel.
local apartLevels = {}
local function apartLevel(lv, kn, kt)
	local o = apartLevels[lv]
	if not o then o = {}; apartLevels[lv] = o end
	for key, v in pairs(lv) do o[key] = v end
	o.nervesDeg, o.nervesLen = lv.nervesDeg * kn, lv.nervesLen * kn
	o.tumbleSd = (lv.tumbleSd or 0) * kt
	return o
end
autothrow.apartLevel = apartLevel

-- The hand a baton of level lname is thrown with (core/togo's baton to go reads it as
-- choose does): the level's swing scale and its level table, tune.apart's when the tilt is
-- apart (tune.tiltApart), else the core's swingScale and the level as it is.
function autothrow.batonHand(lname)
	local t = autothrow.tune
	local apart = t.tiltApart == 1 and t.apart or nil
	local lv = autothrow.cpuLevel(lname)
	if not apart then return t.swingScale[lname] or 1, lv, nil end
	return apart.swingScale[lname] or 1, apartLevel(lv, apart.nerves[lname] or 1, apart.tumble[lname] or 1), apart
end

-- The hand's own sideways tilt (tune.tiltApart on), signed degrees, drawn from r: three
-- values every call. pull is the swing's (+1 / -1), the side a helicopter goes.
function autothrow.handTilt(r, lname, pull)
	local ap = autothrow.tune.apart
	local z, u, u2 = r.normal(1), r.next(), r.next()
	if u < (ap.heli[lname] or 0) then
		return pull * (ap.heliDeg[1] + (ap.heliDeg[2] - ap.heliDeg[1]) * u2)
	end
	local tilt = z * (ap.tiltSd[lname] or 0)
	return tilt
end

-- The computer's level table for a level name (tune.level when unknown).
function autothrow.cpuLevel(name)
	return cpuLevels[name] or cpuLevels[autothrow.tune.level] or cpuLevels.club
end

-- Choose still owns target, stance and ARC. Give the computer the same
-- equipment and meter as a person. A level describes its mistakes only.
-- The opening toss and a turn must go through the same two calls.
function autothrow.solve(q)
	local timed = autothrow.tune.sharedHand == 1
	if timed then q.meter = plan.meter("standard") end
	local sol = plan.solve(q, {})
	if timed and q.projectile == "baton" and sol.back > plan.timedBackLimit() then
		local f, raised = plan.arcFloor(q, plan.timedBackLimit())
		if raised and sol.release < f then
			local r = q.release
			q.release = f
			plan.solve(q, sol)
			q.release = r
		end
	end
	return sol
end

-- Convert the level's aim errors into mistakes on the two bars *before*
-- the meter judges them. Length is a fraction of the POWER scale's reach.
-- A positive side error (right) is an early stop, in the meter's units
-- outside the bar. Inside it, the same forgiveness applies to everyone.
local function timedMistakes(sol, sw, level, r)
	local kubb = sol.projectile == "kubb"
	local side, length = r.normal(1), r.normal(1)
	if not kubb then r.normal(1) end -- retire the wrist error without moving the stream
	local sdSide, sdLen = plan.nervesSd(level, plan.nervesBack(sol, sol.back, kubb), 0, 1, kubb)
	local reach = plan.reach(sol.back) * (1 + length * sdLen)
	local back = sw.back + (plan.backFor(reach) - sol.back)
	local stop = sw.releaseAngle - side * sdSide / sol.level.pullPerDeg
	timedTaps(sw, back, stop, true)
end

function autothrow.release(q, sol, sw, opts)
	if autothrow.tune.sharedHand ~= 1 then return plan.launch(sol, sw, opts, {}) end
	if opts.nerves then timedMistakes(sol, sw, opts.level or q.level, opts.nerves) end
	local tilt = 0
	if sol.projectile == "baton" then
		local step = plan.tune.tiltTickDeg
		tilt = plan.clampTilt(math.floor((opts.handTilt or opts.tilt or 0) / step + 0.5) * step)
	end
	-- The final taps, tilt and spin are the actual inputs shown to the
	-- player. No level, scatter, or other hidden release parameter follows.
	return plan.timedLaunch(sol, sw, tilt, opts.spin, opts.setup)
end

-- A throw for match setup `s` (view frame): Choose (cpu.decide: the target, the spot,
-- the stance and the arc, and why) then the hand. scale (default 1) multiplies every
-- mistake: below 1 a steadier thrower. level: a tw.plan level (default the thrower's,
-- then tune.level). A baton's throw names the piece it is aimed at (`on`, its id: the
-- front kubb of the lane it aims across), a drill none. The decision's reason is not in
-- the result, which reaches the session's actions and recordings: it is tw.cpu.last.
function autothrow.choose(s, r, scale, level)
	scale = scale or 1
	local scale0 = scale
	local t = autothrow.tune
	local cpu = tw.cpu
	local lname = cpu.levelName(s, level)
	-- the hand with its tilt apart (tune.tiltApart): its own swing and king scales and nerves
	local apart = t.tiltApart == 1 and t.apart or nil
	scale = scale * ((apart and apart.swingScale or t.swingScale)[lname] or 1)
	local lvT = autothrow.cpuLevel(lname)
	if apart then lvT = apartLevel(lvT, apart.nerves[lname] or 1, apart.tumble[lname] or 1) end
	local q = { level = lvT, surface = s.surface, law = s.law }
	local d = cpu.decide(s, r, lname)
	local it = d.intent
	local tx, ty = it.tx, it.ty
	if d.kind == "toss" then
		q.spin = it.spin
		q.projectile = "kubb"
	else
		q.projectile = "baton"
		q.aimZ = it.aimZ
	end
	-- straight behind the target on the line it stands on (Choose works a baton's out,
	-- since its arc goes by the distance from there)
	local st = it.stance or plan.stance(tx, ty, s.lineY, it.standY, t.halfWidth, {})
	q.px, q.py, q.tx, q.ty, q.release = st.x, st.y, tx, ty, it.arc
	local sol = autothrow.solve(q)
	if q.projectile == "kubb" then
		-- the inkast's hand by level (tune.inkast), not the level's swingScale
		local ik = t.inkast[lname]
		if ik then scale = scale0 * ik.hand else scale = scale * t.drillScale end
	end
	-- the king shot: the level's mistakes and nerves times kingScale
	local launchLevel = nil
	local ks = (q.projectile == "baton" and it.on == "king") and ((apart and apart.kingScale or t.kingScale)[lname] or 1) or 1
	if ks ~= 1 then
		scale = scale * ks
		launchLevel = kingLevel(q.level, ks)
	end
	local sw = autothrow.swing(sol, r, scale, {})
	-- the tilt apart from the shake (a baton; none on the clean throw), drawn before the nerves
	local handTilt = nil
	if apart and q.projectile == "baton" then
		handTilt = autothrow.handTilt(r, lname, sw.pull)
		if scale <= 0 then handTilt = 0 end
	end
	-- the nerves are the player's (tw.plan.launch), drawn from this stream;
	-- scale 0 is the clean throw, no nerves either
	local L = autothrow.release(q, sol, sw, { projectile = q.projectile, tilt = 0, spin = q.spin, level = launchLevel,
		nerves = scale > 0 and r or nil, handTilt = handTilt, setup = s })
	local a = { x = st.x, y = st.y, swivel = L.swivel, loftDeg = L.loft, speed = L.speed,
		tumbleRate = L.tumble, tilt = L.tilt, legal = L.legal, plan = sol, swing = sw, launch = L, on = it.on,
		tip = L.tip }
	if q.projectile == "kubb" then
		a.drill = { markerX = tx, markerY = ty - s.lineY, noseDown = L.noseDown, rollLand = L.rollLand,
			spin = L.spin, wobble = L.wobble, scatter = L.scatter }
	end
	return a
end

-- Put throw a (autothrow.choose) for setup s into world w: a drilled kubb
-- (world.launchDrill, kubb s.kubb) or a baton (world.launchBaton, the turn's
-- baton id s.batonId). Returns the body.
function autothrow.launch(w, s, a)
	local d = a.drill
	if d then
		return world.launchDrill(w, s.kubb, a.x, a.y, a.swivel, a.loftDeg, a.speed, d.noseDown, d.rollLand,
			d.spin, d.wobble, d.scatter)
	end
	-- from the hand the plan was solved for, as the session throws (flight.handAt:
	-- low and ahead of the feet under flight.tune.nearM, upright over them beyond), leaning
	-- as the square arrival's release lets go of it when the plan has one (a.tip)
	local p = a.plan
	local tip = a.tip
	if tip == nil then tip = p and p.handTip end
	return world.launchBaton(w, a.x, a.y, a.swivel, a.loftDeg, a.speed, a.tumbleRate, a.tilt, s.batonId,
		p and p.handZ, p and p.handFwd, tip)
end

tw.autothrow = autothrow

-- Choose (core/cpu) and Read (core/read) read this file's tune, so they are imported
-- once tw.autothrow is set; choose finds tw.cpu when it is called.
import "core/cpu"
