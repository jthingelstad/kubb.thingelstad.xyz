-- The throw plan's side of the faithful pieces (2026-11-28, built switched off with them,
-- on for the web and the iPhone in 1.7.0; docs/notes/throw.md "The aim with the real
-- pieces"). Pure Lua. tune/faithful.lua puts the pieces into the core's tables; this puts in
-- what the plan, the flight and the computer's hand must read from those pieces, and nothing
-- the pieces do not decide. tune/pointer.lua's apply runs it after `tw.tune.faithful.apply()`
-- (it reads the masses that set gives). The core's defaults are untouched, so the Playdate,
-- which vendors core/ alone, keeps the plan and the hand of the core bit for bit.
--
-- What the plan reads from the pieces, and where:
--   the ground   measured final positions of drilled kubbs across surfaces, spins,
--                lofts and ranges (tune/drillaim.lua, tools/courtaim.lua).
--   the mass     the air's drag. flight.tune.dragK is k = 0.5 rho Cd A / m per kind, its
--                figures worked out for the core's masses (flight.tune.dragMass); a piece
--                of another mass has the same Cd A and k in inverse proportion. The aim
--                (flight.carry, plan.solve, drill.solveAt, autothrow.speedFor) and the
--                world's flight (b.dragK, set when a body is made) both read dragK, so
--                they stay one figure: a 320 g baton 0.00922 (0.0118 at 250 g), a 460 g
--                kubb 0.01687 (0.0194 at 400 g). Read from body.massOf, so it follows the
--                weights the set gives and nothing else
--   the end      nothing to set: the plan's arrival is timed to the leading end's face at
--                the baton's tip (hl + r, the same for the dome and the flat end), and the
--                square arrival brings it level and end on, the attitude the flat end's
--                face meets a kubb with (tools/aimprobe.lua: every clean throw from 1 to
--                8 m fells a lone kubb with the set as without it)
--   the hand   the computer's hand (autothrow.tune.apart, the tilt apart from the shake on
--                since 1.7.0) where a level must differ on the real pieces to stay where the
--                owner set it: tune.hand below. The core keeps its own numbers, the Playdate's
-- The square arrival's numbers (plan.tune square*) and the meters stay the core's: measured
-- with the set and this, none had to differ (docs/notes/throw.md). Since 1.8.0 it also turns
-- on the arm's release for a person's meters (tune.arm below): the baton let go by a hinged
-- hand, the measured arm and the plan's wrist, in place of the square plan's chosen lean and
-- turn.
--
-- Applied since 1.7.0 by tune/pointer.lua's apply (and so tune/touch.lua's), after
-- tune/faithful.lua's: the web and the iPhone. The Playdate applies neither.
import "core/tw"
import "core/body"
import "core/flight"
import "core/autothrow"
import "core/throwplan"
import "tune/fieldaim"

local body, flight, autothrow, plan = tw.body, tw.flight, tw.autothrow, tw.plan

local tune = {}

-- the core's figures, as they were when this was loaded (apply replaces them)
local baseDrag = {}
for kind, k in pairs(flight.tune.dragK) do baseDrag[kind] = k end

-- The air's drag (1/m) for a thrown piece of kind as the pieces now are: the core's
-- flight.tune.dragK figure, scaled from the mass it was worked out for (dragMass) to the
-- mass body.massOf gives a new body of that kind. A piece of that mass keeps the figure
-- exactly.
function tune.dragFor(kind)
	local ft = flight.tune
	local k, m0, bk = baseDrag[kind], ft.dragMass[kind], body.kinds[kind]
	if not (k and m0 and bk) then return k end
	local m = body.massOf(kind, bk)
	if m == m0 then return k end
	return k * m0 / m
end

-- A local equipment profile can select masses after the host tune.
-- Recalculate from the original constants once, before creating bodies.
function tune.refreshDrag()
	local dk = flight.tune.dragK
	local kinds = {}
	for kind in pairs(dk) do kinds[#kinds + 1] = kind end
	for _, kind in ipairs(kinds) do dk[kind] = tune.dragFor(kind) end
end

-- The computer's hand on the real pieces (1.7.0; docs/notes/computer-player.md "The hand on
-- the real pieces"): autothrow.tune.apart's numbers, by table and level, that differ from
-- the core's. The pieces fell more for the same hand (a heavier baton, the islands passing a
-- blow on, the seated base), so a level whose difficulty the owner set is retuned here, on
-- these pieces, and the core's numbers stay the Playdate's. A level not named keeps the
-- core's: measured on the set, it stays where it was.
tune.hand = {
	swingScale = { club = 1.52 },  -- core 1.6; Beginner uses its core swing scale (2.55)
	kingScale = { club = 1.12 },   -- core 1.15
	nerves = { pro = 0.85 },       -- core 1 (pro's nervesDeg and nervesLen times this)
}

-- The arm's release (1.8.0; plan.tune "The arm's release", docs/notes/throw.md): the person's
-- meters whose baton leaves a hinged hand, its lean the arm's angle at the stop and its turn
-- the arm's rate plus the plan's wrist, instead of the square arrival's lean curve and
-- chosen turn. No computer level is touched.
tune.arm = { "easy", "standard", "hard" }

-- Put the plan's values for the pieces as they are into the core's tables. Applied once,
-- at start-up, after tune/faithful.lua's apply and before any world is made (a body takes
-- its drag when it is made). Idempotent.
local applied = false
function tune.apply()
	if applied then return end
	applied = true
	tw.drill.tune.measuredAim = tw.tune.fieldaim
	tw.drill.tune.zeroSpin = 1
	plan.tune.flatHand = 1
	autothrow.tune.sharedHand = 1
	tune.refreshDrag()
	for _, name in ipairs(tune.arm) do
		local m = assert(plan.meters[name], "no plan.meters." .. name)
		m.arm = 1
	end
	-- Only the faithful hand has been measured on the six/seven corner play.
	autothrow.tune.inkast.pro.corner = 1
	local ap = autothrow.tune.apart
	for name, byLevel in pairs(tune.hand) do
		local t = assert(ap[name], "no autothrow.tune.apart." .. name)
		for lv, v in pairs(byLevel) do
			assert(t[lv] ~= nil, "no autothrow.tune.apart." .. name .. "." .. lv)
			t[lv] = v
		end
	end
end

tw.tune = tw.tune or {}
tw.tune.faithfulplan = tune
