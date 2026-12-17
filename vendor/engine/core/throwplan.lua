-- The throw plan (DESIGN.md section 4, "The throw: the crank as a clock").
-- Pure Lua: no playdate.*.
--
-- The player picks a target (a point in the far half), a stance (where they
-- stand on or behind the throwing line) and a plan (the arc as a release
-- angle on the clock, a tilt for a baton, spin for a kubb). tw.plan turns
-- those into the gauge's two targets, the power target (the backswing this
-- throw needs) and the release target (where to stop the crank), and turns a
-- measured swing (core/swing's result) into a launch for core/world.
--
-- The clock, in degrees from 6 o'clock: the backswing goes up the left side
-- (30 = 7 o'clock, 90 = 9, 120 = 10, 180 = 12), the forward swing up the
-- right (30 = 5 o'clock, 90 = 3, 150 = 1, 180 = 12).
--
-- Two scales:
--   power  the backswing sets a launch speed (plan.speedFor). Its scale is
--          the reach (plan.reach): how far a clean baton at the reference
--          arc (3 o'clock, refLoftDeg) carries on flat ground from the hand.
--          0 m at 7 o'clock, 4 m at 9, 8 m at 10, and on up a quadratic:
--          corner to corner (9.4 m) at about 10:17, 13.3 m at 11, 20 m at 12.
--   loft   the release angle sets the launch angle (plan.loftFor), a line
--          through 5 o'clock = 12 degrees and 3 o'clock = 32 (half past 1 =
--          47, 12 o'clock = 62). Under half past 5 (driveKneeDeg, 15: loft 7)
--          the drive (0.16): a steeper line down to loft -15 at 6 o'clock, a
--          release at the bottom of the swing thrown flat or down, hard.
--
-- One frame throughout: the thrower's view frame (core/frame), throwing
-- from lineY toward +y, x to the right. Swivel is radians from straight
-- downfield, + = toward +x (right), as core/flight and core/world use it.
--
-- The functions the throw scene calls every aim frame (stance, snap, solve,
-- the scales) make no tables or closures: they fill an `out` table.
import "core/tw"
import "core/flight"
import "core/pitch"
import "core/drill"
import "core/body"

local sqrt, sin, cos, tan, atan, rad, deg = math.sqrt, math.sin, math.cos, math.tan, math.atan, math.rad, math.deg
local floor, log, pi, abs = math.floor, math.log, math.pi, math.abs

local plan = {}
local flight, drill, body = tw.flight, tw.drill, tw.body

plan.tune = {
	-- Both timed clients let down at 175 degrees. The computer's timed
	-- swing and the touch sampler use the same subdivisions of a degree.
	timedBackMaxDeg = 175,
	timedPrecision = 1024,
	-- A locked horizontal grip for short human throws. Off in the control.
	flatHand = 0,
	flatUntil = 1.10, -- m, includes lateral aim across a group at one metre
	-- the power scale (plan.reach): reach = a u + c u^2 with u = back - reachZeroDeg,
	-- a and c fitted through the two anchors below. A quadratic through
	-- (30, 0), (90, 4), (120, 8) has a = 1/45 and c = 1/1350, both positive, so
	-- it rises from zero, is smooth and monotonic, and gets steeper past 10
	-- o'clock: 9.4 m (corner to corner) at 128.6 degrees (about 10:17), 13.3 m
	-- at 11 o'clock, 20 m at 12 (overpowered: more than any throw needs).
	reachZeroDeg = 30,     -- backswing degrees where the reach is 0 (7 o'clock; the dead zone ends)
	reachAnchor1Deg = 90,  -- 9 o'clock ...
	reachAnchor1 = 4.0,    -- ... carries about 4 m
	reachAnchor2Deg = 120, -- 10 o'clock ...
	reachAnchor2 = 8.0,    -- ... carries 8 m: a baseline baton
	refLoftDeg = 32,       -- the reference arc the reach is measured at: 3 o'clock (loftFor(90))
	-- the loft scale (plan.loftFor): a line through two points
	loftRel1 = 30,  loftAt1 = 12,  -- 5 o'clock: low and flat
	loftRel2 = 90,  loftAt2 = 32,  -- 3 o'clock: the normal throw
	-- the drive (0.16, docs/notes/throw.md "The drive"; the owner, owner-2026-11-22#s2:
	-- "We need a way to throw low and hard into a group"): under driveKneeDeg the loft
	-- falls on a steeper line, from loftFor(driveKneeDeg) (7) to loftAt0 at a release
	-- of 0 (the bottom of the swing). Above the knee every loft is as before
	driveKneeDeg = 15,
	loftAt0 = -15,
	loftMinDeg = -15,      -- a baton's launch angle never goes under this (2 until 0.16) ...
	lineMinDeg = 2,        -- ... the one line's this (plan.loftFor's line: a thrown kubb's loft, and a
	                       -- swing's about a plan from the knee up, as every loft before 0.16)
	loftMaxDeg = 75,       -- ... or over this (a sky ball reaches it)
	-- The floor of a drive: the planned release never asks for a launch speed the swing
	-- cannot give a person steadily, a backswing past driveBackMaxDeg (half past 10, 9
	-- degrees past a baseline baton's 131), nor for a line the geometry cannot make (the
	-- hand too low over the aim for that loft). plan.solve raises a release planned under
	-- the floor to it (plan.arcFloor), so ARC at a target runs from its floor up
	driveBackMaxDeg = 140,
	-- A drive does not flip (owner-2026-11-22#s3: "When throwing at a close Kubb players
	-- do not even have the baton flip. It comes out of the hand and powers into the
	-- group."). Under the knee the planned tumble eases from the level's own at the
	-- knee's loft (7) to none at a release loft of driveTurnToDeg: the baton leaves the hand
	-- upright (or as the short throw's hand tips it) and arrives near upright, turned a
	-- small part of a turn at most. No sideways spin: the tilt, and so the helicopter
	-- rule, is the swing's as before
	driveTurnToDeg = -4,   -- release loft (plan.loftFor, before a short throw's flattening): no turn
	                       -- here and under; the knee's loft (7) keeps the level's own, a line between
	-- the plan (B + d-pad)
	-- A baton's default release goes by how far away its target is, never by what the
	-- target is (Jamie, 2026-11-20: "The closer you are to the target the lower you
	-- throw. A Kubb 1m away you barely even have an arc."; a kubb 5 m away is thrown
	-- "fairly low. Waist high. Only a beginner would throw chest high."; "arc based on
	-- target is just obviously wrong"). A line through two points, kept inside the
	-- plan's release range: half past 5 (loft 7) at 2 m and under, where the short
	-- throw's hand flattens it further (flight.handAt); 4 o'clock (loft 22) at 8 m. At
	-- 5 m that is loft 14.5: the baton's centre peaks about 0.85 m up, its top end at
	-- the waist. Until 0.10 the release went by the target's kind (a base kubb 90, the
	-- king 75, a field kubb 60 whatever the distance): a base kubb from 8 m peaked
	-- head high and one from an advantage line 2 m away was lobbed at loft 32.
	-- From 0.16 that line is plan.sharedArcFor, the computer's until its drive is on;
	-- a person's default is arcLine below
	arcNearM = 2, arcNearDeg = 15,
	arcFarM = 8,  arcFarDeg = 60,
	arc = { drill = 135 }, -- a drilled kubb's default release: half past 1
	-- A baton's default release (0.16, plan.arcFor): one line by distance for every
	-- target, as Jamie ruled on 2026-11-20 (above), lowered: firm and low at close range,
	-- the drive at 1.5 m, the line above again at 8 m (the owner, of a throw on the old
	-- default from the advantage line 1.4 m from a group, owner-2026-11-22#s2: "A real
	-- player would throw hard at a tight group this close"). Knots of (distance m,
	-- release degrees), straight between them; under the first and over the last as
	-- they are. Launch lofts (after a short throw's flattening, flight.handAt): -3.1
	-- at 1 m, -4.65 at 1.5 m (both 7 m/s), 0.5 at 3 m,
	-- 4.9 at 4 m (10.3 m/s), 14.5 at 6 m and 22 at 8 m; from 8 m out the line above
	arcLine = { 1.5, 6, 4, 13.6, 6, 37.5, 8, 60 },
	arcStepDeg = 15,       -- B + up/down moves the release target half an hour
	releaseMinDeg = 0,     -- the planned release stays between 6 o'clock (15, half past 5, until 0.16) ...
	releaseMaxDeg = 165,   -- ... and half past 12
	tiltStepDeg = 5,       -- B + left/right on a baton: one tap tilts the spin plane this much. Measured
	                       -- (tools/tiltgroups.lua, 2026-11-15): tilt deflects the baton after its first
	                       -- hit by only about 0.15 degrees per degree, so finer steps make no visible
	                       -- difference
	tiltMaxDeg = 20,       -- ... up to this either way (Jamie, 2026-11-15: tap up to 20 in steps of 5).
	                       -- With the shake it adds up toward legalTiltDeg, the helicopter
	spinSteps = 3,         -- B + left/right on a kubb: up to this many taps either way
	spinPerStep = 22,      -- rad/s about the long axis per tap (+ clockwise from behind), on top of the
	                       -- wrist's spiral (drill.tune.spiral). A spun drill holds its release attitude to
	                       -- the touch, a gyroscope; once down, spin moves it a little either way: which
	                       -- corner strikes first decides more than the spin (2026-11-16, the plain body
	                       -- with the turf's bite; tools/spinwall.lua)
	-- The plan's controls take any value in their range (Jamie, 2026-11-20: "more analog
	-- allow the slider to select any value in a range"): the release in
	-- releaseMinDeg..releaseMaxDeg, the tilt in -tiltMaxDeg..tiltMaxDeg, the spin in
	-- -spinSteps..spinSteps taps (fractions too). The steps above stay for a press that
	-- jumps (a keyboard's); a tick is the fine move a d-pad held down slides by, one a
	-- frame (about a second across at 30 fps), and one tap still shows
	arcTickDeg = 5,        -- 30 ticks across the release's range
	tiltTickDeg = 1,       -- 40 ticks across the tilt's
	spinTick = 0.25,       -- taps: 24 ticks across the spin's (5.5 rad/s a tick)
	defaultLevel = "club", -- the level when none is given (the computer's standard, plan.levels)
	meter = "standard",    -- the meter every person throws on (plan.meters)
	-- the swing against the plan (plan.launch)
	skyExtraDeg = 45,      -- a sky ball (the crank on past 12): its release counts as this
	                       -- many degrees past where it stopped (at least 12 o'clock), so it
	                       -- leaves near loftMaxDeg, high and short: the large error
	legalTiltDeg = 30,     -- a tilt over this is a helicopter (II.B.1); the old swing's
	                       -- 90 * (1 - smoothness) was legal at 30 or under
	shakeTiltDeg = 90,     -- tilt of a throw with shake 1 at full cost (the old mapping)
	lateralDeg = 3,        -- swivel pull of a throw with shake 1 at full cost (first guess:
	                       -- a baton at 8 m only hits within about 0.4 degrees)
	overPerDeg = 30,       -- the overpower multiplier grows by overGain per this many
	                       -- degrees of backswing past the power target
	steadyBelow = 0.25,    -- shake under this is STEADY
	-- Where a baton is aimed (Tyler's report, 2026-11-16: "all of them went clean
	-- over the field kubb"). A thrower aims at the kubb, not at the turf under it:
	-- the clean throw sends the baton's centre through the target piece at this
	-- share of the piece's height (a kubb 0.15 m tall: 7.5 cm up; the king 0.30
	-- m: 15 cm), so it meets the piece's face instead of coming down at its foot.
	-- A target not on a piece (an empty spot) is aimed at the ground, as before.
	-- Drilled kubbs are not aimed this way (drill.solveAt has its own landing).
	-- 0.5 until 0.9, then 0.3 (a play-test match, 2026-11-20: "batons bounce off
	-- the top of kubbs way too much", 29 of its 41 first touches of a standing
	-- piece on the top). A baton arrives near upright, its lower end a half
	-- length (plan.aimZFor's clearance) under its centre and its upper end as
	-- far over, so a throw a few centimetres high puts its lower end on the
	-- kubb's top; 4.5 cm up a kubb, the lower end meets the body with room over
	-- it (tools/topprobe.lua, docs/notes/real-games.md "Aim lower, at the body").
	aimHeightShare = 0.3,
	aimByTurn = 1,         -- 1 (1.3.0): the centre's height by how the baton arrives (plan.solve); 0 as 1.2
	-- The square arrival (2026-11-28, built switched off; docs/notes/throw.md "The square
	-- arrival"). The owner, owner-2026-11-28#s6: "real players release the baton at the
	-- rotation of their hand, release lower and it is more upright, release at 3 or 4
	-- o'clock and it releases flat"; #s7: half a turn on a 4 m throw, one turn at 8 m, the
	-- baton meeting the kubb squarely; #s8: a hit "is ALL about how the baton hits the
	-- Kubb", head on and level. Until this the baton left the hand upright at every
	-- release (world.batonLaunchState with no tip) and the plan asked for tumbleTurns
	-- whatever the distance, so at 4 m it came in mid-turn, lower end first, and from 5 m
	-- out upright. Switched on (1.5.0) per thrower, not here: each level in plan.levels and
	-- each meter in plan.meters carries square (1 on, 0 off; plan.squareFor), on for the
	-- club and pro computers and a person's Easy, Standard and Hard meters, off for the
	-- beginner computer (docs/notes/throw.md "The square arrival").
	-- With square = 1, a baton planned from flight.tune.nearM out:
	--   the release attitude  the baton leaves the hand leaning forward by
	--              plan.releaseTip(the release as it counts): upright at squareUpDeg (6
	--              o'clock), flat at squareFlatDeg (4 o'clock) and past it, a smoothstep
	--              between (its slope 0 at both ends, so a release near either changes the
	--              attitude least). The launch carries it (L.tip, the action's launch.tip)
	--   the turn   the plan turns it to arrive level and end on at the first touch: of
	--              every turn count that does (tip plus the turn a quarter or three
	--              quarters of a turn, mod a half), the one nearest squareTurnsPerM turns a
	--              metre of the throw, inside the wrist's range (armR, wristShare), timed
	--              to when its leading end meets the target's near face. The owner's half
	--              turn at 4 m and whole turn at 8 m are both one turn in 8 m
	--   the aim    at a piece, the line is solved so the leading end meets the near face
	--              squareMidShare up the piece (0.7: 10.5 cm up a kubb, the end's rim
	--              2 cm under its top), not a half length over a lower end: from
	--              plan.aimZFor's height and crossing (an upright arrival) to that by how
	--              level the arrival planned is. Above the middle because a miss in
	--              length runs short (a soft flick only shortens): at the middle a quarter
	--              of pro's and half of club's batons met the turf first (arrivalprobe)
	-- Every level plans the same turn; tumbleTurns is not read. A level's skill is how
	-- closely it holds the arrival: tumbleSd, its scatter in turns, and its swing's release
	-- (which tips the baton) as before. A deep drive (squareDrive) takes the least turn
	-- that arrives level: no flip. The switch is a number, not a boolean, so the Gym can set
	-- it by path (--set plan.levels.pro.square=0)
	squareUpDeg = 0,       -- release (degrees from 6 o'clock) where the baton leaves upright ...
	squareFlatDeg = 60,    -- ... and where it leaves flat (4 o'clock; flat past it too)
	squareTurnsPerM = 0.125, -- turns a metre the plan's level arrival is chosen nearest (one in 8 m)
	squareMidShare = 0.7,  -- a level baton's leading end meets the piece's face at this share of its height
	squareDrive = 1,       -- a drive (under driveKneeDeg) planned square: 1 a level arrival either way,
	                       -- the least turn that makes one (a quarter turn less the lean: no flip,
	                       -- owner-2026-11-28#s11's spear as near as the hand allows) where the eased
	                       -- turn (driveTurnToDeg) would keep under half the turn, the square turn whole
	                       -- where it would keep more (two good arrivals; between them is the bad one,
	                       -- as flight.tune.nearTurnM's step); 0 the square turn eased as before
	-- The arm's release (1.8.0, built switched off: no core table has arm = 1; on for a
	-- person's Easy, Standard and Hard meters through tune/faithfulplan.lua, the web and the
	-- iPhone; docs/notes/throw.md "The arm's release"). The owner, 2026-11-29: "stop making
	-- rules about physics and object behavior. That needs to be driven by the math." With it
	-- a person's baton leaves a hinged hand, two links, the arm and the wrist:
	--   the arm    as the swing measured it, nothing forgiven: its angle at the stop the
	--              swing recorded leans the baton (plan.armTip), and its angular velocity,
	--              the launch speed over armR, turns it (plan.armRate)
	--   the wrist  the thrower's setting, as the aim is: chosen by plan.solve (plan.wristFor)
	--              for the planned swing, its angle neutral and its rate relative to the arm
	--              the one that brings that swing in level and end on with the turn nearest
	--              the thrower's observed habit (squareTurnsPerM), inside the wrist's range
	-- So a perfect swing arrives square, and a real swing's early or late stop and its fast
	-- or slow arm show in the arrival through the two links alone. No turn count chosen, no
	-- lean curve, no draw. Physical quantities only:
	gripDeg = 0,           -- the baton's lean from the arm's line in the hand: 0, held in line
	                       -- (armR below is the shoulder to the baton's centre)
	wristRateMax = 21.3,   -- rad/s (1220 deg/s): the wrist's flexion speed in an underarm throw,
	                       -- the windmill softball pitch's (high-velocity pitchers, 1220 +/- 505
	                       -- deg/s; a 2001 study in the ISBS proceedings archive,
	                       -- ojs.ub.uni-konstanz.de/cpa/article/view/3831); taken the same either way
	                       -- (a check, extension, is not measured there: that half is an estimate)
	-- The wrist checks the arm's rotation to aim for the level's tumbleTurns.
	-- On longer throws the arm speed limits how much of that rotation can be
	-- checked. A rough release adds seeded variation in turns (tumbleSd).
	armR = 0.9,            -- m, shoulder to the centre of the baton
	wristShare = 0.75,     -- maximum share the wrist can check or add
	tumbleMin = 0,         -- rad/s: the drawn rate never goes under this (no backspin)
	-- Nerves (2026-11-16): before this nothing but the shake put a throw
	-- left or right, so a long throw was as true as a short one. Every
	-- throw, the player's and the computer's, gets two seeded draws in plan.launch (opts.nerves): an angle off the planned
	-- line (degrees, so the miss in metres grows with the range) and a share
	-- of the throw's length. Their sd is the level's nervesDeg and nervesLen
	-- (plan.levels) times three things:
	--   effort     1 + effortGain x (reach / effortRefM - 1), never under
	--              effortMin: the power of the throw (the backswing as it
	--              counts) against a baseline baton
	--   roughness  1 + roughGain x the swing's shake (core/swing): the
	--              swing's own roughness
	--   overpower  the same multiplier as the shake's costs (overGain)
	-- and for a drilled kubb drillNerves of that.
	effortRefM = 8,        -- m: the reach of a baseline baton: effort 1
	effortGain = 2.5,      -- how much a longer reach adds (6 m: 0.375, 10 m: 1.625)
	effortMin = 0.15,      -- effort never goes under this (a 5.2 m reach and under)
	roughGain = 1,         -- shake 1 doubles the spread
	drillNerves = 1,       -- a drilled kubb's nerves against a baton's
	lenMin = -0.5,         -- the length share never takes more than half the throw
	fanSd = 1,             -- the aim fan (plan.spread) is this many sd either side
	-- the verdict's sideways cell (plan.launch's sideV): within straightM of
	-- the planned line at the target is STRAIGHT, else PULLED LEFT or RIGHT;
	-- the length (lenV) within longM of it is ON
	straightM = 0.06,      -- m: about a baton's hit either side of a kubb's centre
	longM = 0.3,           -- m
}

-- Throw levels (DESIGN 4 "Throw levels"): how wide the gauge's targets are and
-- how much a miss costs. First guesses, to be fitted from play.
--   powerHalf    degrees either side of the power target's center
--   releaseHalf  degrees either side of the release target's center
--   inGain       share of an error inside a target that still counts
--   shakeGain    share of the shake's tilt and pull that counts
--   overGain     how fast overpowering multiplies the shake's costs
--   nervesDeg    sd of the angle off the planned line (degrees) at effort 1,
--                a clean swing and no overpower (plan.tune "Nerves")
--   nervesLen    sd of the length error, a share of the throw, the same way
--   tumbleSd     sd of the tumble, in turns over the planned flight, times the
--                swing's roughness and the overpower (plan.tune "the baton's tumble")
--   drillScatter how unsteady the hand leaves a drilled kubb: the release scatter
--                (drill.tune pitchSdDps, yawSdDps, spinSd, noseSdDeg) times this
--                (0.11). It decides how often the kubb lands dead (world.tune
--                deadLanding): pro nearly always, club about half, beginner seldom
--   square       the square arrival (plan.tune "The square arrival", 1.5.0): 1 the baton
--                leaves the hand leaning as its release lets go and is planned to arrive
--                level, 0 upright and tumbleTurns as before. On for club and pro: on against
--                off at the same level, 400 games each, pro scored 71.4% (67.2 to 75.6) and
--                club 66.2% (61.9 to 70.6); off for kid and beginner, which lost with it
--                (36.0%, 41.3%)
-- club's nervesDeg 0.8 until 0.13: then its base kubbs from 8 m fell 19.5% (the bottom of
-- club's reference row, 19 to 27) and the recorded people on the person's meter beat it
-- about 60 games in 100; at 0.5 it is 25% and they win about 49 (docs/notes/gym.md)
-- club's tumbleSd 0.06 until 1.3.0: with autothrow's swingScale.club 1.5 at 0.08 the recorded
-- people on the honest Standard meter win about 40 games in 100 against club, where they won 20
-- (docs/notes/computer-player.md "Club against a typical player")
plan.levels = {
	-- (the Kid computer, 0.15.0 to 2.1.0, went with Kid mode in 2.1.1: docs/notes/kid-mode.md)
	beginner = { powerHalf = 15, releaseHalf = 30, inGain = 0.1, shakeGain = 0.5,  overGain = 0.5,
		nervesDeg = 1.6, nervesLen = 0.06, tumbleTurns = 0.62, tumbleSd = 0.10, drillScatter = 2, square = 0 },
	club     = { powerHalf = 8,  releaseHalf = 18, inGain = 0.3, shakeGain = 0.75, overGain = 0.75,
		nervesDeg = 0.5, nervesLen = 0.03, tumbleTurns = 0.50, tumbleSd = 0.08, drillScatter = 1, square = 1 },
	pro      = { powerHalf = 4,  releaseHalf = 10, inGain = 0.6, shakeGain = 1,    overGain = 1,
		nervesDeg = 0.5, nervesLen = 0.02, tumbleTurns = 0.50, tumbleSd = 0.035, drillScatter = 0.35, square = 1 },
}
plan.LEVELS = { "beginner", "club", "pro" }

-- The person's meter (0.13; the owner, 2026-11-21: "player level really should only
-- mean for the computer opponent. It doesn't mean anything for the human player. The
-- human player should be playing based on their capabilities."). plan.levels above is
-- the computer's standard only (autothrow.cpuLevel). Every person throws on one meter,
-- whatever level a player, a thrower or the session names: the session plans a
-- person's throw with q.meter = plan.meter() and plan.solve turns it into a
-- level-shaped table for the throw's distance and projectile (plan.meterLevel), which
-- plan.launch then reads from the solution as it reads a level.
--
-- The bars carry the difficulty, by distance and never by a level: wide for a short
-- throw and narrow for a long one, half widths powerHalf8 and releaseHalf8 at 8 m
-- times 1 + widen x (8 - d), never under narrowMin, d held to nearM..farM (a kubb's:
-- kubbPower and kubbRelease times that). The meter is honest: a swing inside both bars counts inGain of its
-- error, a steady swing's shake counts shakeIn of itself (under plan.tune.steadyBelow;
-- past it in full, plan.shrink's knee), and a measured shake changes the release. Outside a bar the error counts as before, so every miss has a readable
-- cause.
-- The honest meter (1.3.0; the owner, 2026-11-26: what the player does must show in the
-- result, no hidden random draw on a person's throw, a perfect throw always lands, and a
-- drilled kubb is not placed "literally wherever you want"). A person's throw has no
-- nerves (nervesDeg, nervesLen and tumbleSd 0: no draws are made). Instead the release sets the line inside its bar too:
-- at the bar's edge the throw is edgeM off the line at the target, in between in
-- proportion, and past the edge that plus pullPerDeg a degree (plan.releasePull). A thrown
-- kubb takes the same pull (kubbPull past the bar; none on a meter without it) and an
-- error inside a bar counts kubbInGain of itself (a baton's inGain). Three player levels
-- (a person's `throw`: easy, standard, hard; docs/SESSION.md) are three meters. Since
-- 3.1.1 easy's is standard's (a client swings Easy slower) and hard's bars are narrower;
-- a meter never makes a good throw fail.
-- plan.tune.meter names the meter the session uses by default. (The Kid meter, 0.15.0 to
-- 2.1.0, went with Kid mode in 2.1.1: docs/notes/kid-mode.md.)
plan.meters = {
	standard = {
		powerHalf8 = 2, releaseHalf8 = 5, widen = 0.45, nearM = 3, farM = 10, narrowMin = 0.5,
		-- a thrown kubb's bars are a baton's (0.16; 1.35 times them until then). The owner,
		-- owner-2026-11-22#s4: "Drilling physics is great. Amazing. But the player can now
		-- drill too good." On the wider bars the recorded hand's drill swings were mostly
		-- inside both, so they kept the clean hand (drillScatter, pro's) and landed dead
		-- 74% of the time against the club computer's 56%; on these, 62% (docs/notes/throw.md
		-- "The person's meter", the thrown kubb)
		kubbPower = 1, kubbRelease = 1,
		-- (built in 0.18.0, not shipped) powerSpeed = { speed m/s, distance m, ... }: a baton's
		-- power bar held to the bar of the distance a throw on the line before needs its
		-- planned speed at, when that is farther (plan.meterLevel). Measured and left off:
		-- docs/notes/throw.md "A hard throw's power bar"
		inGain = 0.1, pullPerDeg = 0.25, shakeIn = 0.1, shakeGain = 0.75, overGain = 0.75,
		-- the honest meter (1.3.0): no nerves; the release sets the line inside its bar
		-- (edgeM at the edge) and past it, for a thrown kubb too (kubbPull), and a kubb's
		-- error inside a bar counts kubbInGain. releaseHalf8 7.5 until 1.3.0. edgeM 3.5 cm,
		-- under the 5.7 cm a baton's centre may be off a kubb's and still touch it: at 5 cm
		-- a swing at a corner of both bars could glance off (docs/notes/throw.md "The bars'
		-- corners"); pullPerDeg 0.25 past the bar (0.15 until 1.3.0) so a release past it is
		-- pulled about as far as at 5 cm a degree past the edge, and farther beyond
		nervesDeg = 0, nervesLen = 0, tumbleTurns = 0.50, tumbleSd = 0,
		edgeM = 0.035, kubbPull = 0.15, kubbInGain = 0.3,
		square = 1,  -- the square arrival (1.5.0; plan.levels "square")
	},
	-- the player levels (1.3.0): a person's `throw`, easy and hard beside standard. The
	-- same honest rules (no nerves, the release's pull, a kubb's), only the bars differ:
	-- hard's narrower; inside both bars and steady a throw goes where aimed at every level.
	-- easy: standard's bars and gains (3.1.1; Jamie, 2026-12-14: "the diff between easy and
	-- standard should be the speed of the throw with easy slower. And then standard to hard
	-- should be the targets are smaller"). A client swings Easy's timed release slower, so
	-- the same timing error is a smaller error in degrees; the meter is standard's. From
	-- 1.3.0 to 3.1 easy's bars were two and a half times standard's at 8 m (5 / 12), with
	-- inGain 0.04 and kubbInGain 0.12 (docs/notes/throw.md "The honest meter")
	easy = {
		powerHalf8 = 2, releaseHalf8 = 5, widen = 0.45, nearM = 3, farM = 10, narrowMin = 0.5,
		kubbPower = 1, kubbRelease = 1,
		inGain = 0.1, pullPerDeg = 0.25, shakeIn = 0.1, shakeGain = 0.75, overGain = 0.75,
		nervesDeg = 0, nervesLen = 0, tumbleTurns = 0.50, tumbleSd = 0,
		edgeM = 0.035, kubbPull = 0.15, kubbInGain = 0.3,
		square = 1,
	},
	-- hard: standard's power bar (2 at 8 m: the floor the meter keeps so a bar stays usable
	-- on a phone and a crank; 1.5 in the 1.3.0 draft) and seven tenths of its release bar
	-- (3.5), the same gains: a release has to be truer, the backswing as true as standard's
	hard = {
		powerHalf8 = 2, releaseHalf8 = 3.5, widen = 0.45, nearM = 3, farM = 10, narrowMin = 0.5,
		kubbPower = 1, kubbRelease = 1,
		inGain = 0.1, pullPerDeg = 0.25, shakeIn = 0.1, shakeGain = 0.75, overGain = 0.75,
		nervesDeg = 0, nervesLen = 0, tumbleTurns = 0.50, tumbleSd = 0,
		edgeM = 0.035, kubbPull = 0.15, kubbInGain = 0.3,
		square = 1,  -- the square arrival (1.5.0; plan.levels "square")
	},
}

-- A person's player levels (1.3.0): the meters a player entry's `throw` may name, easiest
-- first, and the one a player without it throws on.
plan.THROW_LEVELS = { "easy", "standard", "hard" }
plan.THROW_DEFAULT = "standard"
function plan.isThrowLevel(v)
	return v == "easy" or v == "standard" or v == "hard"
end

-- The meter for a name (nil: plan.tune.meter). Any name it does not know is the
-- standard meter: a level name ("club") is not a meter.
function plan.meter(name)
	return plan.meters[name or plan.tune.meter] or plan.meters.standard
end

-- The level-shaped table a person's throw at distance d (m) with projectile ("baton"
-- or "kubb") is planned and launched on, from meter m (plan.meters). Fills and
-- returns out (a new table when nil): powerHalf, releaseHalf, inGain (a kubb's:
-- kubbInGain when the meter has one), shakeIn, pullPerDeg (a kubb's: kubbPull), edgeM, shakeGain, overGain, nervesDeg, nervesLen, tumbleTurns, tumbleSd,
-- square, and meter = m.
function plan.meterLevel(m, d, projectile, out, speed)
	out = out or {}
	d = d or 8
	if d < m.nearM then d = m.nearM elseif d > m.farM then d = m.farM end
	local k = 1 + m.widen * (8 - d)
	if k < m.narrowMin then k = m.narrowMin end
	-- the power bar goes by how hard the throw is (0.18.0): a baton's planned speed counts
	-- as the distance a throw on the line before needs it at (powerSpeed), when that is
	-- farther than the target, so a drive's full swing holds a full swing's bar
	local kpow = k
	local ps = m.powerSpeed
	if ps and speed and projectile ~= "kubb" and speed > ps[1] then
		local dp = ps[#ps]
		for i = 3, #ps - 1, 2 do
			if speed <= ps[i] then
				dp = ps[i - 1] + (speed - ps[i - 2]) * (ps[i + 1] - ps[i - 1]) / (ps[i] - ps[i - 2])
				break
			end
		end
		if speed > ps[#ps - 1] then dp = ps[#ps] end
		if dp > d then
			if dp > m.farM then dp = m.farM end
			kpow = 1 + m.widen * (8 - dp)
			if kpow < m.narrowMin then kpow = m.narrowMin end
		end
	end
	local kp, kr = 1, 1
	if projectile == "kubb" then kp, kr = m.kubbPower or 1, m.kubbRelease or 1 end
	out.powerHalf, out.releaseHalf = m.powerHalf8 * kpow * kp, m.releaseHalf8 * k * kr
	out.inGain, out.shakeIn, out.shakeGain, out.overGain = m.inGain, m.shakeIn, m.shakeGain, m.overGain
	out.pullPerDeg, out.edgeM = m.pullPerDeg, m.edgeM
	-- a thrown kubb (1.3.0): its own share of an error inside a bar, and the release's
	-- pull at kubbPull (none on a meter without it: the Kid meter's kubb is not pulled)
	if projectile == "kubb" then
		out.inGain = m.kubbInGain or m.inGain
		out.pullPerDeg = m.kubbPull
	end
	out.nervesDeg, out.nervesLen, out.tumbleTurns, out.tumbleSd = m.nervesDeg, m.nervesLen, m.tumbleTurns, m.tumbleSd
	out.square = m.square
	out.meter = m
	return out
end

-- The shake as it counts at level lv, before shakeGain and the overpower: the swing's
-- shake as it is, or on a person's meter (lv.shakeIn) a steady swing's forgiven
-- (plan.shrink with steadyBelow as the bar). plan.unshake is its inverse.
function plan.shakeCounts(shake, lv)
	if lv.shakeIn then return plan.shrink(shake, plan.tune.steadyBelow, lv.shakeIn) end
	return shake
end
function plan.unshake(c, lv)
	if not lv.shakeIn then return c end
	local h, g = plan.tune.steadyBelow, lv.shakeIn
	if c <= h * g then return g > 0 and c / g or 0 end
	return c - h * g + h
end

-- The level table for a name or a level table (nil: tune.defaultLevel).
function plan.level(l)
	if type(l) == "table" then return l end
	return plan.levels[l or plan.tune.defaultLevel] or plan.levels[plan.tune.defaultLevel]
end
local levelOf = plan.level

-- Is the square arrival on for level or meter lv (a table: plan.levels, plan.meters or
-- plan.meterLevel's; a name: plan.level's)? Its square field, 1 on (1.5.0).
function plan.squareFor(lv)
	if type(lv) ~= "table" then lv = levelOf(lv) end
	return lv.square == 1
end

-- The release's pull (a person's baton, 0.13; a thrown kubb and inside the bar, 1.3.0):
-- degrees off the planned line, + = right, for a release er degrees off the release
-- target's centre at level lv, the throw dist metres long. A late release (HIGH side)
-- pulls left and an early one (LOW side) right. Inside the bar the pull grows in
-- proportion to the error, so that at the bar's edge the throw is lv.edgeM off the line
-- at the target (none without edgeM or a distance); past the edge, that plus pullPerDeg
-- a degree past it. 0 for a level without pullPerDeg (the computer's, the Kid meter's
-- kubb). The same release always gives the same pull: no draw.
function plan.releasePull(lv, er, dist)
	local k = lv.pullPerDeg
	if not k then return 0 end
	local h = lv.releaseHalf
	local e = 0
	local em = lv.edgeM
	if em and em > 0 and dist and dist > 0 then e = deg(atan(em / dist)) end
	if er > h then return -e - k * (er - h) end
	if er < -h then return e + k * (-h - er) end
	if e == 0 or h <= 0 then return 0 end
	return -e * er / h
end

-- ---------------------------------------------------------------------------
-- The scales

-- The quadratic's coefficients from the anchors (worked out per call from the
-- tune, so a change to it takes at once; a few multiplications).
local function reachCoeffs()
	local t = plan.tune
	local u1, u2 = t.reachAnchor1Deg - t.reachZeroDeg, t.reachAnchor2Deg - t.reachZeroDeg
	local c = (t.reachAnchor2 / u2 - t.reachAnchor1 / u1) / (u2 - u1)
	return t.reachAnchor1 / u1 - c * u1, c
end

-- Meters a clean baton thrown with this backswing (degrees) carries at the
-- reference arc on flat ground from the hand height: the power scale.
function plan.reach(backDeg)
	local u = backDeg - plan.tune.reachZeroDeg
	if u <= 0 then return 0 end
	local a, c = reachCoeffs()
	return a * u + c * u * u
end

-- The backswing (degrees) whose reach is reachM: plan.reach's inverse.
function plan.backFor(reachM)
	local z = plan.tune.reachZeroDeg
	if reachM <= 0 then return z end
	local a, c = reachCoeffs()
	if c < 1e-12 then return z + reachM / a end
	return z + (-a + sqrt(a * a + 4 * c * reachM)) / (2 * c)
end

-- The speed that carries a baton R (m) from hand height h to the ground at
-- loft e (radians) through still air, with its drag: flight.predict's arc
-- (flight.speedForCarry), and that flight's time (s).
-- The arm's backswing-to-speed calibration uses Earth as its reference. Only
-- a trajectory or a target solve takes the scene law.
local function carrySpeed(R, e, h, law)
	return flight.speedForCarry(R, e, h, flight.tune.dragK.baton, law)
end
-- (h is the hand's height over the point the carry ends at: the ground, or
-- in plan.solve the aim height, plan.aimZFor)

-- The launch speed (m/s) a backswing gives with a full flick: the speed whose
-- clean flight at refLoftDeg carries plan.reach(backDeg).
function plan.speedFor(backDeg)
	local R = plan.reach(backDeg)
	if R <= 0 then return 0 end
	local ft = flight.tune
	local v = carrySpeed(R, rad(plan.tune.refLoftDeg), ft.handHeight)
	return v
end

-- How far a launch speed carries at the reference arc (m): the reach it is.
function plan.reachForSpeed(speed)
	local _, ly = flight.predict(0, 0, 0, plan.tune.refLoftDeg, speed)
	return ly
end

-- The backswing (degrees) that gives this launch speed with a full flick.
function plan.backForSpeed(speed)
	if speed <= 0 then return plan.tune.reachZeroDeg end
	return plan.backFor(plan.reachForSpeed(speed))
end

-- The launch angle (degrees) for a planned release angle (degrees past 6 o'clock on
-- the forward side), clamped to loftMinDeg..loftMaxDeg: under driveKneeDeg the drive's
-- steeper line (0.16). line: the one line through 5 and 3 o'clock whatever the release,
-- clamped to lineMinDeg, as every loft was before 0.16 (a thrown kubb's, which has no
-- drive, and the swing's error about a plan: plan.launchLoft).
function plan.loftFor(releaseDeg, line)
	local t = plan.tune
	local k = t.driveKneeDeg
	local l
	if line then
		l = t.loftAt1 + (releaseDeg - t.loftRel1) * (t.loftAt2 - t.loftAt1) / (t.loftRel2 - t.loftRel1)
		if l < t.lineMinDeg then return t.lineMinDeg end
		if l > t.loftMaxDeg then return t.loftMaxDeg end
		return l
	elseif releaseDeg < k then
		-- the drive's steeper line (0.16)
		local lk = t.loftAt1 + (k - t.loftRel1) * (t.loftAt2 - t.loftAt1) / (t.loftRel2 - t.loftRel1)
		l = t.loftAt0 + releaseDeg * (lk - t.loftAt0) / k
	else
		l = t.loftAt1 + (releaseDeg - t.loftRel1) * (t.loftAt2 - t.loftAt1) / (t.loftRel2 - t.loftRel1)
	end
	if l < t.loftMinDeg then return t.loftMinDeg end
	if l > t.loftMaxDeg then return t.loftMaxDeg end
	return l
end

-- The release angle (degrees) for a launch angle: plan.loftFor's inverse (line: the
-- one line's).
function plan.releaseFor(loftDeg, line)
	local t = plan.tune
	local lmin = line and t.lineMinDeg or t.loftMinDeg
	if loftDeg < lmin then loftDeg = lmin elseif loftDeg > t.loftMaxDeg then loftDeg = t.loftMaxDeg end
	if line then return t.loftRel1 + (loftDeg - t.loftAt1) * (t.loftRel2 - t.loftRel1) / (t.loftAt2 - t.loftAt1) end
	local k = t.driveKneeDeg
	local lk = t.loftAt1 + (k - t.loftRel1) * (t.loftAt2 - t.loftAt1) / (t.loftRel2 - t.loftRel1)
	if loftDeg < lk then return (loftDeg - t.loftAt0) * k / (lk - t.loftAt0) end
	return t.loftRel1 + (loftDeg - t.loftAt1) * (t.loftRel2 - t.loftRel1) / (t.loftAt2 - t.loftAt1)
end

-- The launch loft (degrees, before a short throw's flattening) of a swing whose release
-- counts as effRel against a plan at release planned: a plan from the knee up, or a
-- thrown kubb, plan.loftFor(effRel, true) as always; a drive, its planned loft plus the
-- error at the one line's slope, a third of a degree a degree (0.16), so a release off
-- the plan costs the same loft whatever the plan, and a drive's error never falls onto
-- the drive's steeper line.
function plan.launchLoft(planned, effRel, kubb)
	local t = plan.tune
	if kubb or planned >= t.driveKneeDeg then return plan.loftFor(effRel, true) end
	local l = plan.loftFor(planned) + (effRel - planned) * (t.loftAt2 - t.loftAt1) / (t.loftRel2 - t.loftRel1)
	if l < t.loftMinDeg then return t.loftMinDeg end
	if l > t.loftMaxDeg then return t.loftMaxDeg end
	return l
end

-- The baton's planned tumble rate (rad/s) for a clean launch at speed (m/s)
-- and loftDeg (plan.tune, "the baton's tumble"): tumbleTurns over the flight,
-- inside the wrist's range about the arm's rate. The rate only; the clean
-- flight's time is plan.flightTime, or T when the caller has it already
-- (plan.solve: the speed's own solve gives it).
function plan.flightTime(speed, loftDeg, z, law)
	local _, _, T = flight.predict(0, 0, 0, loftDeg or plan.tune.refLoftDeg, speed, z, nil, nil, law)
	return T
end
function plan.tumbleFor(speed, loftDeg, T, level)
	local t = plan.tune
	T = T or plan.flightTime(speed, loftDeg)
	local arm = speed / t.armR
	local lo, hi = arm * (1 - t.wristShare), arm * (1 + t.wristShare)
	local r = T > 0 and 2 * pi * (plan.level(level).tumbleTurns or plan.levels.club.tumbleTurns) / T or 0
	if r < lo then r = lo elseif r > hi then r = hi end
	return r
end

-- The square arrival (plan.squareFor): how far (rad) a baton released at rel degrees
-- past 6 o'clock leans forward from upright as it leaves the hand. 0 at and under
-- squareUpDeg, pi/2 (flat, the upper end forward) at and past squareFlatDeg, a smoothstep
-- between. No tables.
function plan.releaseTip(rel)
	local t = plan.tune
	local x = (rel - t.squareUpDeg) / (t.squareFlatDeg - t.squareUpDeg)
	if x <= 0 then return 0 end
	if x >= 1 then return 0.5 * pi end
	return 0.5 * pi * x * x * (3 - 2 * x)
end

-- The square arrival's turn (plan.squareFor): for a baton released leaning tip (rad)
-- at speed (m/s) that reaches the touch Tc (s) later, d (m) from the stance to the
-- target: the angle (rad) it turns to arrive level and end on (tip + th a quarter turn
-- plus a whole number of half turns) and the rate (rad/s). Of those angles, the one
-- nearest squareTurnsPerM x d turns, or with least (a drive, squareDrive 1) the smallest,
-- then the nearest the wrist's range allows (armR, wristShare). th0 (optional): keep
-- this angle, only the rate is worked out again. A turn no level arrival fits the
-- wrist's range for is the range's nearest end. No tables.
local function squareTurn(speed, Tc, tip, d, least, th0)
	local t = plan.tune
	if not (Tc > 0) then return 0, 0 end
	local arm = speed / t.armR
	local lo, hi = arm * (1 - t.wristShare), arm * (1 + t.wristShare)
	local th = th0
	if not th then
		if least then
			th = 0.5 * pi - tip
		else
			local k = floor((2 * pi * t.squareTurnsPerM * d + tip - 0.5 * pi) / pi + 0.5)
			th = 0.5 * pi + pi * k - tip
		end
		while th < 0 do th = th + pi end
		-- the nearest level arrival inside the wrist's range
		while th / Tc > hi and th - pi >= 0 do th = th - pi end
		while th / Tc < lo and (th + pi) / Tc <= hi do th = th + pi end
	end
	local r = th / Tc
	if r < lo then r = lo elseif r > hi then r = hi end
	return th, r
end

-- The arm's release (plan.tune "The arm's release", 1.8.0): is it on for level or meter lv
-- (its arm field, 1 on; off in every core table, on for a person's Easy, Standard and Hard
-- meters through tune/faithfulplan.lua)? It is how a square plan's baton is let go, so it
-- needs the square arrival on too (plan.squareFor): with square 0 a baton leaves upright
-- as before 1.5.0, whatever arm says.
function plan.armFor(lv)
	if type(lv) ~= "table" then lv = levelOf(lv) end
	return lv.arm == 1 and lv.square == 1
end

-- How far (rad) a baton held in line with the arm leans forward from upright as the arm
-- lets it go at rel degrees past 6 o'clock: the arm's own angle, plus the grip's
-- (gripDeg). A rigid baton turns with the arm until it leaves the hand.
function plan.armTip(rel)
	return rad(rel + plan.tune.gripDeg)
end

-- The baton's end-over-end rate (rad/s) as it leaves an arm whose hand sends its centre off
-- at speed (m/s): the arm's angular velocity, speed / armR (a rigid body turning about the
-- shoulder, its centre armR out).
function plan.armRate(speed)
	return speed / plan.tune.armR
end

-- The wrist's setting (1.8.0, the arm's release): the angle (rad, forward of the arm's line)
-- and the rate (rad/s, relative to the arm) a thrower's wrist adds for a baton the arm
-- lets go leaning tip (rad) and turning at r (rad/s) that reaches its touch Tc (s) later, d
-- (m) from the stance. With no halfTurns request the wrist is neutral, in line with the arm, so the lean
-- stays the arm's measured angle. The rate is the thrower's habitual technique, taken from
-- observation, as 1.7.0's square plan chose its turn: of the arrivals level and end on (the
-- turn tip + turn a quarter turn plus a whole number of half turns) whose rate the wrist's
-- range allows (|rate| up to wristRateMax, and the baton not planned to turn backwards: r +
-- rate at least tumbleMin), the one whose turn is nearest squareTurnsPerM turns a metre (the
-- owner's half a turn at 4 m and one at 8 m). The wrist rate follows from that turn and what
-- the arm gives. When no level arrival lies inside the range, the range's nearer end, and the
-- arrival is what that gives.
function plan.wristFor(tip, r, Tc, d, halfTurns)
	if not (Tc and Tc > 0) then return 0, 0 end
	local t = plan.tune
	local m = t.wristRateMax
	local lo, hi = r - m, r + m
	if lo < t.tumbleMin then lo = t.tumbleMin end
	if hi < lo then return 0, lo - r end
	-- At a fixed range the development hand keeps the same leading end
	-- across ARC. A short touch shot can reach horizontal at release.
	-- Keep it there to avoid making the wrist reverse the baton.
	local angle = 0
	local k = halfTurns or floor((2 * pi * t.squareTurnsPerM * (d or 0) + tip - 0.5 * pi) / pi + 0.5)
	local th = 0.5 * pi + pi * k - tip
	if halfTurns ~= nil then
		if th < 0 then angle, th = th, 0 end
	else
		-- The original wrist can choose another half-turn within its range.
		while th / Tc > hi and (th - pi) / Tc >= lo do th = th - pi end
		while th / Tc < lo and (th + pi) / Tc <= hi do th = th + pi end
	end
	local w = th / Tc
	if w > hi then w = hi elseif w < lo then w = lo end
	return angle, w - r
end
-- The arrival plan.solve predicts with the arm's release, wrapped to (-pi/2, pi/2]: 0 is
-- level and end on, + turned past it, - short of it.
local function wrapArrival(A)
	local g = (A - 0.5 * pi) % pi
	if g > 0.5 * pi then g = g - pi end
	return g
end
plan.wrapArrival = wrapArrival

-- Clamp a planned release to releaseMinDeg..releaseMaxDeg (projectile "kubb": from
-- driveKneeDeg, a thrown kubb has no drive).
function plan.clampRelease(releaseDeg, projectile)
	local t = plan.tune
	if projectile == "kubb" and releaseDeg < t.driveKneeDeg then return t.driveKneeDeg end
	if releaseDeg < t.releaseMinDeg then return t.releaseMinDeg end
	if releaseDeg > t.releaseMaxDeg then return t.releaseMaxDeg end
	return releaseDeg
end

-- Keep the centre of POWER one tick inside the timed let-down.
function plan.timedBackLimit()
	return plan.tune.timedBackMaxDeg - 1 / plan.tune.timedPrecision
end

-- The lowest release plan.solve will plan question q at (0.16, the drive's floor): a
-- baton's floor for its stance, target and aim height (plan.tune.driveBackMaxDeg; the
-- knee where nothing under it can be made), a thrown kubb's the knee. q is not changed.
-- A client that steps ARC itself (the Playdate's B + up/down) steps from
-- max(release, floor) and never under the floor, so a step always moves the throw.
-- With a timed power limit, return a second value true if it raised the floor.
local floorSol = {}
function plan.arcFloor(q, maxBack)
	if q.projectile == "kubb" then return plan.tune.driveKneeDeg end
	local r = q.release
	q.release = plan.tune.releaseMinDeg
	local f = plan.solve(q, floorSol).release
	if maxBack and floorSol.back > maxBack then
		-- At long range even the knee can require more power than a tap
		-- can deliver. Solve the actual arrival (including the wrist and
		-- the leading end), keeping the reachable side of the bracket.
		local lo, hi = f, plan.tune.releaseMaxDeg
		local a = floorSol.back - maxBack
		q.release = hi
		local b = plan.solve(q, floorSol).back - maxBack
		if b <= 0 then
			-- As in driveFloor, Illinois steps avoid dozens of full solves
			-- per aim frame. Measure the gap in actual backswing degrees.
			local side = 0
			for _ = 1, 24 do
				local mid = hi - b * (hi - lo) / (b - a)
				if not (mid > lo and mid < hi) then mid = (lo + hi) / 2 end
				if mid == lo or mid == hi then break end
				q.release = mid
				local gap = plan.solve(q, floorSol).back - maxBack
				if gap <= 0 then
					hi, b = mid, gap
					if gap >= -1e-6 then break end
					if side == 1 then a = a / 2 end
					side = 1
				else
					lo, a = mid, gap
					if side == -1 then b = b / 2 end
					side = -1
				end
			end
			q.release = r
			return hi, true
		end
		-- Outside the legal pitch even the top of ARC might be out
		-- of range. No floor can fix that. Keep the physical plan.
	end
	q.release = r
	return f
end

-- Clamp a planned tilt (a baton, degrees) to -tiltMaxDeg..tiltMaxDeg and a planned spin
-- (a kubb, taps, any fraction) to -spinSteps..spinSteps.
function plan.clampTilt(deg)
	local m = plan.tune.tiltMaxDeg
	if deg < -m then return -m end
	if deg > m then return m end
	return deg
end

function plan.clampSpin(taps)
	local m = plan.tune.spinSteps
	if taps < -m then return -m end
	if taps > m then return m end
	return taps
end

-- Reference release in degrees. The regular arm follows this line.
-- The low hand uses its power and selects a shallower trajectory below.
local function lineArc(kind, d)
	local t = plan.tune
	if kind == "drill" then return t.arc.drill end
	local k = t.arcLine
	d = d or t.arcFarM
	-- from the last knot (8 m) out, the line before, as before
	if d >= k[#k - 1] then return plan.sharedArcFor(d) end
	if d <= k[1] then return plan.clampRelease(k[2]) end
	for i = 3, #k - 1, 2 do
		if d <= k[i] then
			return plan.clampRelease(k[i - 1] + (d - k[i - 2]) * (k[i + 1] - k[i - 1]) / (k[i] - k[i - 2]))
		end
	end
	return plan.clampRelease(k[#k])
end

-- The line every baton's default followed from 0.10 to 0.15 (arcNearDeg at arcNearM and
-- under, arcFarDeg at arcFarM, straight between): the computer's arc until its drive is
-- switched on (core/cpu, cpu.tune.drive), and the "before" of the measuring tools.
function plan.sharedArcFor(d)
	local t = plan.tune
	d = d or t.arcFarM
	if d < t.arcNearM then return t.arcNearDeg end
	return plan.clampRelease(t.arcNearDeg + (d - t.arcNearM) * (t.arcFarDeg - t.arcNearDeg) / (t.arcFarM - t.arcNearM))
end

-- The height (m) a baton's centre is aimed through a piece of this kind:
-- "king" the king, anything else a kubb ("base", "field", "kubb"); nil (no
-- piece: an empty spot) the ground, 0. aimHeightShare of the piece's height.
function plan.aimZFor(kind)
	if not kind then return 0 end
	local k = kind == "king" and body.kinds.king or body.kinds.kubb
	-- At a half turn the lower end leads into the target. Give that end
	-- clearance over the grass as the centre crosses the near face.
	return plan.tune.aimHeightShare * 2 * k.hz + body.kinds.baton.hl
end

-- ---------------------------------------------------------------------------
-- Stance, snap and solve (every aim frame)

-- The default stance: straight behind the target (x clamped inside
-- +/- halfWidth, the line's ends), as far forward as allowed (forwardY, the
-- advantage line or the baseline; nil = lineY). Fills out.x, out.y.
function plan.stance(tx, ty, lineY, forwardY, halfWidth, out)
	local x = tx
	if x < -halfWidth then x = -halfWidth elseif x > halfWidth then x = halfWidth end
	out.x, out.y = x, forwardY or lineY
	return out
end

-- The nearest of targets[1..n] (each {x, y}: standing kubbs and the king)
-- within radius of (tx, ty), and its index; nil when none is that close.
function plan.snap(tx, ty, targets, n, radius)
	local best, bi, bd = nil, nil, radius * radius
	for i = 1, n do
		local p = targets[i]
		local dx, dy = p.x - tx, p.y - ty
		local d = dx * dx + dy * dy
		if d <= bd then best, bi, bd = p, i, d end
	end
	return best, bi
end

-- plan.speedFor(driveBackMaxDeg), the fastest a planned drive may be: one carry solve,
-- kept for the inputs it was worked out from (the reach at the top backswing, the
-- reference loft, the hand's height, the baton's drag, g and the carry's step), so a plan
-- under the knee spends no solve on it (1.0; it cost one a plan). The same bits.
local topR, topLoft, topHand, topDrag, topG, topStep, topV = nil, nil, nil, nil, nil, nil, nil
local function topSpeed()
	local pt, ft = plan.tune, flight.tune
	local R = plan.reach(pt.driveBackMaxDeg)
	if R == topR and pt.refLoftDeg == topLoft and ft.handHeight == topHand and ft.dragK.baton == topDrag
		and ft.g == topG and ft.carryStep == topStep then
		return topV
	end
	topR, topLoft, topHand, topDrag, topG, topStep = R, pt.refLoftDeg, ft.handHeight, ft.dragK.baton, ft.g, ft.carryStep
	topV = plan.speedFor(pt.driveBackMaxDeg)
	return topV
end

-- Over the swing's top speed by drag-free flight alone (1.0)? A line at loft e (radians)
-- over R (m) from a hand hz (m) over the aim, den = R tan(e) + hz > 0, needs at least the
-- drag-free speed sqrt(g R^2 / (2 cos^2 e den)): drag only adds to the speed a line
-- needs, so a line whose drag-free speed is past vmax is unfit with no carry. Close to
-- the line straight at the aim (2 to 5 m from release 0, about 4e-5 m clear) that carry
-- ran 3000 steps to return nan. Only with the hand over the aim (hz > 0, every throw the
-- game plans; there the carry speed was measured at 1.004 times the drag-free speed or
-- more wherever the drag-free one is near vmax). Returns the drag-free speed's excess
-- over vmax when it is over (a positive lower bound of the carry speed's), else nil.
local function dragFreeOver(R, e, hz, den, vmax, law)
	if hz <= 0 then return nil end
	local c = cos(e)
	local v = sqrt((law and law.g or flight.tune.g) * R * R / (2 * c * c * den))
	if v > vmax then return v - vmax end
	return nil
end

-- The drive's floor (0.16; made cheap in 0.18.0): the lowest release under the knee
-- whose line a hand hz (m) over the aim makes over R (m) at loft share flat, at no more
-- than plan.speedFor(driveBackMaxDeg); the knee when none under it does. The carry speed
-- falls as the release rises, so the floor is the root of speed(release) = vmax: from the
-- line's geometric limit (the loft straight at the aim, under which no speed reaches it)
-- Illinois steps on [unfit, fit] to 1e-7 degrees, the fitting end returned, about 6 to 10
-- carry speeds where 0.16's bisection spent 24. A release whose drag-free speed is
-- already past vmax costs no carry (dragFreeOver, 1.0: its excess stands in for the
-- carry's, the same sign). Kept for the last (R, flat, hz, vmax), so a plan whose release
-- alone changed, and plan.arcFloor after it, reuse it. No tables and no closures.
local floorR, floorFlat, floorHz, floorV, floorRel = nil, nil, nil, nil, nil
local floorLaw
local huge = math.huge
-- the floor's gap at release r: the carry speed less vmax (huge for a line no speed
-- reaches), or the drag-free excess when that alone is over
local function floorGap(r, R, flat, hz, vmax, law)
	local e = rad(plan.loftFor(r) * flat)
	-- at or under the line straight at the aim no speed reaches it
	local den = R * tan(e) + hz
	if den <= 0 then return huge end
	local over = dragFreeOver(R, e, hz, den, vmax, law)
	if over then return over end
	local sp = carrySpeed(R, e, hz, law)
	if sp ~= sp or sp <= 0 then return huge end
	return sp - vmax
end
local function driveFloor(R, flat, hz, law)
	local pt = plan.tune
	local vmax = topSpeed()
	if R == floorR and flat == floorFlat and hz == floorHz and vmax == floorV and law == floorLaw then return floorRel end
	local knee = pt.driveKneeDeg
	local res
	local gb = floorGap(knee, R, flat, hz, vmax, law)
	if gb > 0 then
		res = knee
	else
		local a = pt.releaseMinDeg
		local ga = floorGap(a, R, flat, hz, vmax, law)
		if ga <= 0 then
			res = a
		else
			-- under the line straight at the aim no speed reaches it: start just over it
			if ga == huge and flat > 0 then
				local eMin = deg(atan(-hz, R)) / flat
				local r0 = plan.releaseFor(eMin)
				if r0 > a and r0 < knee then
					local r1 = r0 + 1e-6 * (knee - r0)
					local g1 = floorGap(r1, R, flat, hz, vmax, law)
					if g1 > 0 then a, ga = r1, g1 end
				end
			end
			local b = knee
			local side = 0
			for _ = 1, 60 do
				if b - a <= 1e-7 then break end
				local m
				if ga == huge then m = 0.5 * (a + b)
				else
					m = b - gb * (b - a) / (gb - ga)
					if not (m > a and m < b) then m = 0.5 * (a + b) end
				end
				-- On the Playdate the bracket can be two adjacent floats wider
				-- than the tolerance. Its midpoint then rounds to an endpoint;
				-- b is already the lowest representable feasible release.
				if m == a or m == b then break end
				local gm = floorGap(m, R, flat, hz, vmax, law)
				if gm <= 0 then
					b, gb = m, gm
					if side == 1 and ga ~= huge then ga = 0.5 * ga end
					side = 1
				else
					a, ga = m, gm
					if side == -1 then gb = 0.5 * gb end
					side = -1
				end
			end
			res = b
		end
	end
	floorR, floorFlat, floorHz, floorV, floorRel, floorLaw = R, flat, hz, vmax, res, law
	return res
end

-- A baton's line for plan.solve: from the stance R metres short of the target, the
-- planned release rel and its loft (flattened by flat), the hand at h and the aim at z,
-- the release and loft it is thrown at (a drive under the knee may be raised to the
-- floor, driveFloor) and the clean speed and flight time that carry it there. No tables.
local function batonLine(R, rel, loft, flat, h, z, law)
	local pt = plan.tune
	local fitSpeed, fitT = nil, nil
	if rel < pt.driveKneeDeg then
		-- the drive's floor (plan.tune.driveBackMaxDeg): a release whose line the hand
		-- cannot make or whose speed is past the swing's is raised to the lowest that
		-- can (driveFloor), never past the knee (above it every release is as before
		-- 0.16). A release that fits costs one carry speed and no floor; one whose
		-- drag-free speed is already past the swing's costs no carry (1.0)
		local e, hz = rad(loft), h - z
		local den = R * tan(e) + hz
		if den > 0 then
			local vmax = topSpeed()
			if not dragFreeOver(R, e, hz, den, vmax, law) then
				local sp, spT = carrySpeed(R, e, hz, law)
				-- a line that fits keeps its carry speed: the same call as below, the same bits
				if sp == sp and sp > 0 and sp <= vmax then fitSpeed, fitT = sp, spT end
			end
		end
		if not fitSpeed then
			rel = driveFloor(R, flat, h - z, law)
			loft = plan.loftFor(rel) * flat
		end
	end
	local speed, T = fitSpeed, fitT
	if not speed then speed, T = carrySpeed(R, rad(loft), h - z, law) end
	return rel, loft, speed, T
end

-- A drive's planned turn (plan.tune.driveTurnToDeg): from the knee's loft down the turn
-- eases to none. The rate for release rel.
local function driveEase(rel)
	local pt = plan.tune
	if rel >= pt.driveKneeDeg then return 0 end
	local l0 = plan.loftFor(pt.driveKneeDeg)
	local f = (l0 - plan.loftFor(rel)) / (l0 - pt.driveTurnToDeg)
	if f > 1 then f = 1 end
	return f
end
local function driveTurn(rate, rel)
	if rel >= plan.tune.driveKneeDeg then return rate end
	return rate * (1 - driveEase(rel))
end

-- Share of the regular arm motion. A short blast translates the baton
-- horizontally. Rotate progressively into the ordinary release, with a
-- zero slope at both joins. The arm turns about its original axis.
function plan.armShare(d)
	local lo, hi = plan.tune.flatUntil, flight.tune.nearM
	if d <= lo then return 0 end
	if d >= hi then return 1 end
	local t = (d-lo)/(hi-lo)
	return t*t*(3-2*t)
end

-- The old full-height line becomes level just short of three metres.
-- Use its slope to blend back to that posture, independent of the
-- chosen ARC, power, target, and whether other wood is present.
local function lowShare(d)
	if d <= flight.tune.nearM then return 1 end
	local loft = plan.loftFor(lineArc("baton",d))
	if loft >= 0 then return 0 end
	local full = plan.loftFor(lineArc("baton",flight.tune.nearM))
	if full >= 0 then return 0 end
	local t = math.min(1,loft/full)
	return t*t*(3-2*t)
end

local function strikeHeight(height,d)
	local mid = height * plan.tune.squareMidShare
	if plan.tune.flatHand ~= 1 then return mid end
	local high = 2*body.kinds.kubb.hz - body.kinds.baton.rim
	if mid >= high then return high + plan.armShare(d)*(mid-high) end
	if d <= flight.tune.nearM then return high end
	return mid + (high-mid)*lowShare(d)
end

local function driveReach()
	return body.kinds.baton.length/2 + body.kinds.kubb.hx
end

-- Keep the blast's hand height as the wrist starts to turn. Previously
-- the hand climbed to 0.6 m while the default still pointed down. A
-- level baton then reached wood with a steep downward velocity.
local function lowHeight(law,share)
	local ft,d = flight.tune,plan.tune.flatUntil
	local h,fwd,flat = flight.handBounds(d)
	local z = strikeHeight(2*body.kinds.kubb.hz,d)
	local e = rad(plan.loftFor(lineArc("baton",d))*flat)
	local low = flight.driveHeight(h,z,d-fwd-driveReach(),z,ft.nearDriveSpeed,e,law)
	return low + (ft.handHeight-low)*(1-share)
end

-- Preserve the power of the original drive. At the end of the wrist
-- transition and beyond, use the old line's speed from full height.
function plan.drivePace(d,law)
	local ft = flight.tune
	local share = plan.armShare(d)
	if share == 0 then return ft.nearDriveSpeed end
	local range = math.max(d,ft.nearM)
	local z = strikeHeight(2*body.kinds.kubb.hz,range)
	local e = rad(plan.loftFor(lineArc("baton",range)))
	local pace = carrySpeed(range-driveReach(),e,ft.handHeight-z,law)
	return ft.nearDriveSpeed + share*(pace-ft.nearDriveSpeed)
end

-- Find the shallow departure angle for the requested carry. Start at
-- the drag-free line and refine against the same flight as the power
-- solver. This only selects the initial slider position.
local function driveLoft(R,h,v,law)
	local ft = flight.tune
	local g = law and law.g or ft.g
	local a = g*R/(v*v)
	-- Rationalized low root of h + R tan(e) = g R² / (2 v² cos²(e)).
	local e = atan((a-2*h/R)/(1+sqrt(1+2*g*h/(v*v)-a*a)))
	local previous = e
	local r = flight.carry(v,e,h,ft.dragK.baton,law)
	if abs(r-R)<1e-7 then return e end
	e = e + 0.001
	for _=1,6 do
		local nextR = flight.carry(v,e,h,ft.dragK.baton,law)
		if nextR == r or abs(nextR-R)<1e-7 then break end
		local nextE = e-(nextR-R)*(e-previous)/(nextR-r)
		previous,r,e = e,nextR,nextE
	end
	return e
end

function plan.arcFor(kind,d,law)
	if kind == "drill" or plan.tune.flatHand ~= 1 or not d or d <= plan.tune.flatUntil then
		return lineArc(kind,d)
	end
	local share = lowShare(d)
	if share == 0 then return lineArc(kind,d) end
	local _,fwd,flat = flight.handBounds(math.min(d,flight.tune.nearM))
	local z = strikeHeight(2*body.kinds.kubb.hz,d)
	local e = driveLoft(d-fwd-driveReach(),lowHeight(law,share)-z,plan.drivePace(d,law),law)
	return plan.releaseFor(deg(e)/flat)
end

-- A low hand cannot hang the full length of the baton vertically
-- over an advantage line. Keep the lower end a hand clearance above
-- standing wood, regardless of where the player sets their feet.
-- The greatest departure from level is share*pi/2 radians. Bound
-- the axial projection using sin(a) <= a, including a tilted plane.
local function gripShare(d,h)
	local b = body.kinds.baton
	local room = h - 2*body.kinds.kubb.hz - flight.tune.nearLow - b.r
	local limit = math.max(0,room)/((b.length/2-b.rim)*pi/2)
	return math.min(plan.armShare(d),limit)
end

-- Use the same nominal release for the planner, stance and actual throw.
-- Keep a low hand behind midfield even when aiming through the front row.
function plan.handAt(d,law,arm,py)
	if not arm or plan.tune.flatHand ~= 1 then return flight.handAt(d,law) end
	local ft = flight.tune
	local low = lowShare(d)
	if low == 0 then return flight.handAt(d,law) end
	local rel = plan.arcFor("baton",d,law)
	local h,fwd,flat,near = flight.handBounds(math.min(d,ft.nearM))
	-- Leave room for a real flight. If the arm has to retract, refit
	-- the hand height for the longer carry at the same default pace.
	local reach = driveReach()
	local line = math.max(0,tw.pitch.center-py)
	local limit = line - body.kinds.king.hx - body.kinds.baton.length/2 - flight.minCarry
	if d > plan.tune.flatUntil and (near == 0 or fwd <= limit) then
		h = lowHeight(law,low)
	else
		local share = plan.armShare(d)
		fwd = math.min(fwd,d-reach-flight.minCarry)
		if limit < fwd then fwd = limit + share*(fwd-limit) end
		local height = strikeHeight(2*body.kinds.kubb.hz,d)
		local lo = math.max(flight.lowHand(pi/2+share*(plan.armTip(rel)-pi/2)),height)
		h = flight.driveHeight(h,lo,d-fwd-reach,height,plan.drivePace(d,law),rad(plan.loftFor(rel)*flat),law)
	end
	local grip = gripShare(d,h)
	return h,fwd,flat,near,pi/2+grip*(plan.armTip(rel)-pi/2),grip
end

-- A firm grip cancels the arm's turn at *actual* release speed. The
-- validator must use this same function for weak and overpowered swings.
function plan.launchRate(sol,speed)
	local rate = plan.armRate(speed) + (sol.wristRate or 0)
	-- A weak swing can turn slower than the wrist was set to check.
	-- Enforce the same forward limit the planner used at nominal speed.
	if plan.tune.flatHand == 1 then rate = math.max(rate,plan.tune.tumbleMin) end
	if sol.armShare then return rate * sol.armShare end
	return rate
end

-- A level grip can be locked, or the wrist can exactly cancel the arm
-- at this speed. Nominal speed supplies the preview, measured speed the
-- throw. Reconstruct both from the plan instead of a distance threshold.
function plan.flatBaton(sol, speed)
	return plan.tune.flatHand == 1 and sol.arm == true
		and flight.levelGrip(plan.launchRate(sol, speed), sol.squareTip)
end

local function armPose(tip,rate,T,d,share,halfTurns)
	local a,w = plan.wristFor(tip,rate,T,d,halfTurns)
	if not share then return a,w,rate+w end
	local locked = pi/2-tip
	return locked+share*(a-locked),w,(rate+w)*share
end

-- Solve the plan. q = { projectile = "baton" | "kubb", px, py (the stance),
-- tx, ty (the target), release (planned degrees, clamped to the plan's
-- range), level (name or table: the computer's standard, plan.levels) or meter (a
-- person's: plan.meters, which wins over level; the solution's level is then
-- plan.meterLevel's table for the throw's distance), surface and spin (a kubb's ground and
-- planned spin in taps: how far it runs on, drill.slideFor; nil: grass, none),
-- aimZ (a baton: the height its centre is aimed through at the target,
-- plan.aimZFor; nil: 0, the ground) }. Fills and returns `out`:
--   swivel     radians, + = right
--   dist       m from the stance to the target
--   loft       degrees, loftFor(release)
--   speed      m/s of the clean launch: a baton's center passes through the
--              target at aimZ (flight.carry to that height); a kubb's drill
--              rests on it (drill.solveAt at that loft)
--   aimZ       the height the baton's centre is aimed at (0 for a kubb)
--   back       the backswing that gives that speed with a full flick
--   powerLo, powerHi      the power target: back -/+ level.powerHalf (a meter's: by distance)
--   release, releaseLo, releaseHi   the release target: release -/+ level.releaseHalf
--   projectile, px, py, tx, ty, level (the level table)
--   tumble, flightT   a baton's planned tumble (rad/s) and clean flight time to the
--              target at aimZ (plan.tumbleFor)
--   handZ, handFwd    a baton's hand: height and how far ahead of the stance it lets
--              go (flight.handAt of dist; handHeight and 0 from flight.tune.nearM out)
--   square, squareTip, squareTurn   with the square arrival on for the level or meter
--              (plan.squareFor), a baton from nearM out: true,
--              the planned release's lean (rad, plan.releaseTip) and the turn (rad) to a level
--              arrival; else nil
--   arm, arrival, touchT   with the arm's release on (plan.armFor, 1.8.0) in place of the
--              chosen lean and turn: true, the arrival it predicts (rad in the turning plane,
--              plan.wrapArrival folds it to level 0) and the time to that touch (s);
--              squareTip and squareTurn are then the arm's lean and the turn to the touch, and
--              tumble the arm's rate plus the wrist's (plan.armTip, plan.armRate);
--              wristAngle, wristRate the wrist's setting (plan.wristFor); else nil
-- For a kubb also drill.solveAt's x, band and T.
function plan.solve(q, out)
	out.armShare = nil
	local law = q.law
	out.law = law
	local lv = q.meter or levelOf(q.level)
	local rel = plan.clampRelease(q.release or plan.arcFor(q.projectile == "kubb" and "drill" or "baton"), q.projectile)
	local loft = plan.loftFor(rel, q.projectile == "kubb")
	local px, py, tx, ty = q.px, q.py, q.tx, q.ty
	if q.projectile == "kubb" then
		drill.solveAt(tx, ty, py, loft, out, px, q.surface, (q.spin or 0) * plan.tune.spinPerStep, law)
		out.tumble, out.flightT, out.aimZ, out.handZ, out.handFwd, out.loftShare, out.handTip = nil, nil, 0, nil, nil, nil, nil
		out.nearShare = nil
	else
		local dx, dy = tx - px, ty - py
		local d = sqrt(dx * dx + dy * dy)
		local ft = flight.tune
		local z = q.aimZ or 0
		-- a short throw (flight.tune "The hand at a short throw"): the hand lower
		-- and ahead of the feet, the loft flatter, and the centre aimed through a
		-- piece's face rather than over its top
		local h, fwd, flat, near, tip, grip = plan.handAt(d, law, plan.armFor(lv), py)
		out.handZ, out.handFwd, out.loftShare, out.handTip, out.nearShare = h, fwd, flat, tip, near
		if near > 0 and z > 0 then z = z + (ft.nearAimZ - z) * near end
		if flat ~= 1 then loft = loft * flat end
		local R = d - fwd
		if R < 0.1 then R = 0.1 end
		local pt = plan.tune
		local rel0, loft0 = rel, loft
		local speed, T
		rel, loft, speed, T = batonLine(R, rel, loft, flat, h, z, law)
		local firm = ft.nearSpeed
		if near > 0 then firm = firm + (flight.driveSpeed(near) - firm) * driveEase(rel) end
		if near > 0 and z > 0 and speed < firm and h - z > 0.005 then
			-- the hand is as low as it goes (flight.handAt) and the bowl would still
			-- be soft: aim higher through the face until it is firm again (the
			-- carry shortens as the drop does), never within 5 mm of the hand
			-- (the speed and time at b are kept: the answer is b, and solving it
			-- again would give the same bits. Once a and b are neighbouring floats
			-- the midpoint is one of them and nothing more can move: a 32-bit float
			-- gets there, a double does not.)
			local a, b = z, h - 0.005
			-- A descending line must stay above the straight line to the aim.
			-- Leave the drop due to gravity over R at the requested speed. This
			-- bounds the high end (drag and the slope only add to that drop).
			if loft < 0 then
				local drop = (law and law.g or ft.g) * R * R / (2 * firm * firm) - R * tan(rad(loft))
				if h - drop < b then b = h - drop end
			end
			local sb, Tb = carrySpeed(R, rad(loft), h - b, law)
			if sb <= firm then
				z = b
			else
				for _ = 1, 20 do
					local m = 0.5 * (a + b)
					if m == a or m == b then break end
					local sm, Tm = carrySpeed(R, rad(loft), h - m, law)
					if sm < firm then a = m else b, sb, Tb = m, sm, Tm end
				end
				z = b
			end
			speed, T = sb, Tb
		end
		out.swivel, out.dist, out.loft, out.aimZ = atan(dx, dy), d, loft, z
		out.speed = speed
		out.square, out.squareTip, out.squareTurn = nil, nil, nil
		out.arm, out.arrival, out.touchT, out.wristAngle, out.wristRate = nil, nil, nil, nil, nil
		if plan.armFor(lv) and (near == 0 or pt.flatHand == 1) and T and T > 0 then
			local share = grip and grip < 1 and grip or nil
			out.armShare = share
			-- the arm's release (plan.armFor, plan.tune "The arm's release"): two links, the arm
			-- and the wrist. The arm leans the baton plan.armTip(rel) and turns it at
			-- plan.armRate(speed); the wrist, the thrower's setting as the aim is, adds its turn
			-- relative to the arm (plan.wristFor), the least that makes the planned swing arrive
			-- level and end on, inside the wrist's range. At a piece the line is solved as the
			-- square arrival's is, so the leading end meets the face squareMidShare up by how
			-- level the predicted arrival is (the aim, not the flight), and the wrist again
			local B, K = body.kinds.baton, body.kinds.kubb
			local lead = B.hl + B.r + K.hx
			local Tc = T
			if z > 0 and R > lead then Tc = T * (R - lead) / R end
			local tip, r = plan.armTip(rel), plan.armRate(speed)
			-- Choose the throwing technique once, using the habitual turn
			-- count at the default release for this distance. The slider
			-- changes the trajectory and flight time, never the turn count.
			local halfTurns
			if pt.flatHand == 1 then
				local habitual = plan.armTip(lineArc("baton",d))
				halfTurns = floor((2 * pi * pt.squareTurnsPerM * d + habitual) / pi)
			end
			local wa, wr, turn = armPose(tip,r,Tc,d,share,halfTurns)
			local A = tip + wa + turn * Tc
			if z > 0 then
				local face = q.aimZ or z
				local mid = strikeHeight((face - B.hl) / pt.aimHeightShare,d)
				if mid > 0 and mid < face then
					local c, sn = cos(A), sin(A)
					if c < 0 then c = -c end
					if sn < 0 then sn = -sn end
					-- The grip changes the rotation, never the length.
					local R2 = R - lead * sn
					if R2 < flight.minCarry then R2 = flight.minCarry end
					z = mid + (face - mid) * c
					if grip and d > pt.flatUntil then z = math.min(z,h-0.005) end
					rel, loft, speed, T = batonLine(R2, rel0, loft0, flat, h, z, law)
					Tc = T
					tip, r = plan.armTip(rel), plan.armRate(speed)
					wa, wr, turn = armPose(tip,r,Tc,d,share,halfTurns)
					A = tip + wa + turn * Tc
					out.loft, out.aimZ, out.speed = loft, z, speed
				end
			end
			out.tumble, out.flightT = turn, T
			out.arm, out.arrival, out.touchT = true, A, Tc
			out.wristAngle, out.wristRate = wa, wr
			out.squareTip, out.squareTurn = tip + wa, turn * Tc
		elseif plan.squareFor(lv) and near == 0 and T and T > 0 then
			-- the square arrival (plan.squareFor, the level's or the meter's): the release's lean and the turn to a
			-- level arrival; at a piece, the line solved again so the leading end meets the
			-- near face at the piece's middle (from plan.aimZFor's height and the centre's
			-- crossing by how level the arrival planned is), and the turn timed to that touch
			local tip = plan.releaseTip(rel)
			local drive = rel < pt.driveKneeDeg
			-- a drive that keeps under half its turn (driveEase over a half) takes the least
			-- level turn; one that keeps more, the square turn whole (squareDrive 1)
			local least = drive and pt.squareDrive == 1 and driveEase(rel) > 0.5
			local Tc = T
			local B, K = body.kinds.baton, body.kinds.kubb
			local lead = B.hl + B.r + K.hx
			if z > 0 and R > lead then Tc = T * (R - lead) / R end
			local th, r = squareTurn(speed, Tc, tip, d, least)
			if drive and pt.squareDrive ~= 1 then r = driveTurn(r, rel) end
			if z > 0 then
				local mid = (z - B.hl) / pt.aimHeightShare * pt.squareMidShare
				if mid > 0 and mid < z then
					local A = tip + r * Tc
					local c, sn = cos(A), sin(A)
					if c < 0 then c = -c end
					if sn < 0 then sn = -sn end
					local R2 = R - lead * sn
					if R2 < 0.1 then R2 = 0.1 end
					z = mid + (z - mid) * c
					rel, loft, speed, T = batonLine(R2, rel0, loft0, flat, h, z, law)
					-- (a drive raised to its floor leans another way: the same arrival)
					local tip2 = plan.releaseTip(rel)
					th, r = squareTurn(speed, T, tip2, d, least, th + tip - tip2)
					tip = tip2
					if drive and pt.squareDrive ~= 1 then r = driveTurn(r, rel) end
					out.loft, out.aimZ, out.speed = loft, z, speed
				end
			end
			out.tumble, out.flightT = r > pt.tumbleMin and r or pt.tumbleMin, T
			out.square, out.squareTip, out.squareTurn = true, tip, th
		else
			out.tumble, out.flightT = plan.tumbleFor(speed, loft, T, lv), T
		end
		if near > 0 and not out.arm and T > 0 then
			-- the turn it arrives with (flight.nearTurn): a share of the way from
			-- the level's own rate to the one that makes it; flat into the face is
			-- kept inside the wrist's range (plan.tumbleFor's)
			local turnDeg, share = flight.nearTurn(d)
			local r = out.tumble + ((rad(turnDeg) - tip) / T - out.tumble) * share
			if d < ft.nearTurnM then
				local arm = speed / plan.tune.armR
				local lo, hi = arm * (1 - plan.tune.wristShare), arm * (1 + plan.tune.wristShare)
				if r < lo then r = lo elseif r > hi then r = hi end
			end
			out.tumble = r > plan.tune.tumbleMin and r or plan.tune.tumbleMin
		end
		-- a drive does not flip (plan.tune.driveTurnToDeg): from the knee's loft down
		-- the planned turn eases to none
		if not out.square and not out.arm then out.tumble = driveTurn(out.tumble, rel) end
		if pt.aimByTurn == 1 and not out.square and not out.arm and near == 0 and z > 0 and T and T > 0 then
			-- the aim by how the baton arrives (1.3.0): plan.aimZFor puts the centre a half
			-- length over the lower end, for a baton that arrives upright. One that has made
			-- about a quarter turn (a drive at 3 to 4 m: the drive's turn eases to none) arrives
			-- lying along its line, and at that height its centre passed over a kubb's top: a
			-- perfect swing at 3.1 to 3.45 m missed one kubb in seven, and a release a little late
			-- inside its bar missed every one at 3.5 m (docs/notes/throw.md "The bars' corners").
			-- So the centre is put that end's height over the same point: hl x |cos| of the turn
			-- the plan arrives with, solved again once at that height. Only a baton that arrives
			-- short of a half turn: one past it (beginner's and club's 0.62 turns) is as before
			local hl = body.kinds.baton.hl
			local th = out.tumble * T
			local c = cos(th)
			if c < 0 then c = -c end
			local z2 = z - hl * (1 - c)
			if th < pi and z2 < z then
				z = z2
				rel, loft, speed, T = batonLine(R, rel0, loft0, flat, h, z, law)
				out.loft, out.aimZ, out.speed = loft, z, speed
				out.tumble, out.flightT = driveTurn(plan.tumbleFor(speed, loft, T, lv), rel), T
			end
		end
	end
	if q.meter then
		-- a person's throw: the meter's bars for this distance (plan.meterLevel)
		local ml = out.level
		if type(ml) ~= "table" or ml.meter ~= q.meter then ml = nil end
		lv = plan.meterLevel(q.meter, out.dist, q.projectile, ml, out.speed)
	end
	local back = plan.backForSpeed(out.speed)
	out.back, out.powerLo, out.powerHi = back, back - lv.powerHalf, back + lv.powerHalf
	out.release, out.releaseLo, out.releaseHi = rel, rel - lv.releaseHalf, rel + lv.releaseHalf
	out.projectile, out.px, out.py, out.tx, out.ty, out.level = q.projectile or "baton", px, py, tx, ty, lv
	return out
end

-- ---------------------------------------------------------------------------
-- Nerves (plan.tune "Nerves")

-- A seeded stream (Park-Miller with a scrambled seed): r.next() in [0, 1),
-- r.uniform(a, b), r.normal(sd). core/autothrow's rng is this one.
function plan.rng(seed)
	local h = floor(seed) & 0xffffffff
	h = ((h ~ (h >> 16)) * 0x45d9f3b) & 0xffffffff
	h = ((h ~ (h >> 16)) * 0x45d9f3b) & 0xffffffff
	h = h ~ (h >> 16)
	local s = h % 2147483647
	if s <= 0 then s = s + 2147483646 end
	local r = {}
	function r.next()
		s = (s * 48271) % 2147483647
		return (s - 1) / 2147483646
	end
	for _ = 1, 8 do r.next() end
	-- A stream of its own for another purpose (an integer), seeded from where this one
	-- stands and the purpose, drawing nothing from this one (1.5.0: Choose's, core/cpu
	-- cpu.decide), so what the other stream draws never moves this one's later draws.
	function r.fork(purpose)
		return plan.rng((s ~ ((purpose * 0x85EBCA6B) & 0x7fffffff)) & 0x7fffffff)
	end
	function r.uniform(a, b) return a + (b - a) * r.next() end
	function r.normal(sd)
		local u1 = r.next()
		if u1 < 1e-12 then u1 = 1e-12 end
		return sd * sqrt(-2 * log(u1)) * cos(2 * pi * r.next())
	end
	return r
end

-- The seed of a player's throw: from the swing as measured and the plan, the
-- way world.seedFrom seeds the ground from the launch, so the same swing at
-- the same plan draws the same nerves (replays, tests) and every other throw
-- its own.
local function mix(h, v)
	return (h ~ floor((v or 0) * 4096)) * 0x9E3779B1 & 0x7fffffff
end
local function swingSeed(sol, r)
	local h = mix(0x2545F491, r.back)
	h = mix(h, r.releaseAngle)
	h = mix(h, r.flickDps or r.flickFrac)
	h = mix(h, r.shake)
	h = mix(h, sol.tx)
	h = mix(h, sol.ty)
	h = mix(h, sol.px)
	return mix(h, sol.py)
end
plan.swingSeed = swingSeed

-- The effort of a throw with backswing back: its reach (plan.reach) against
-- effortRefM.
local function effortFor(back)
	local t = plan.tune
	local e = 1 + t.effortGain * (plan.reach(back) / t.effortRefM - 1)
	if e < t.effortMin then return t.effortMin end
	return e
end

-- The nerves' two sds for a throw at level lv (name or table) with backswing
-- back (degrees, as it counts), shake (0..1), overpower multiplier over (1:
-- none) and kubb (a drilled kubb): the angle off the line (degrees) and the
-- length share. No tables.
function plan.nervesSd(lv, back, shake, over, kubb)
	local t = plan.tune
	lv = levelOf(lv)
	local k = effortFor(back) * (1 + t.roughGain * (shake or 0)) * (over or 1)
	if kubb then k = k * t.drillNerves end
	return (lv.nervesDeg or 0) * k, (lv.nervesLen or 0) * k
end

-- The backswing a baton's nerves go by (plan.nervesSd's back), for a swing that
-- counts as effBack against the plan sol: the nerves go by how far the throw is,
-- not by how far back the arm went. A flat throw needs more backswing than a lofted
-- one to the same spot and is not a harder throw for it (until 0.10 it was: the
-- nerves read the backswing itself). So: the backswing that reaches the planned
-- distance on the reference arc (plan.backFor), the distance scaled as this swing's
-- reach is against the plan's, so a swing past the target still counts as a longer
-- throw. A kubb's (its plan has one arc to judge by) is effBack as it is.
function plan.nervesBack(sol, effBack, kubb)
	if kubb or not (sol.dist and sol.back) then return effBack end
	local r0 = plan.reach(sol.back)
	if r0 <= 0.1 then return effBack end
	return plan.backFor(plan.reach(effBack) * sol.dist / r0)
end

-- The aim fan for solution sol (plan.solve) at its own power with a clean
-- swing: how far either side of the planned line (m) the throw spreads at
-- range m from the thrower (fanSd sds), and the sd of the angle (degrees).
-- (An aim fan drawn from it was tried in the throw scene on 2026-11-16 and
-- dropped: at club level 1 sd at 8 m is about 0.1 m, inside the target
-- circle, so the fan read as a narrow lane, not a spread.)
function plan.spread(sol, range, level)
	local kubb = sol.projectile == "kubb"
	local sd = plan.nervesSd(level or sol.level, plan.nervesBack(sol, sol.back, kubb), 0, 1, kubb)
	return tan(rad(sd * plan.tune.fanSd)) * range, sd
end

-- The aim fan's two edges: from the thrower at px, py to the target tx, ty
-- (any frame with y down the pitch), the points plan.spread's half width
-- either side of the target, across the line. Fills and returns out (lx,
-- ly and rx, ry the two edges, half the half width in m).
function plan.fan(sol, px, py, tx, ty, level, out)
	out = out or {}
	local dx, dy = tx - px, ty - py
	local range = sqrt(dx * dx + dy * dy)
	local half = plan.spread(sol, range, level)
	local nx, ny = 0, 0
	if range > 0 then nx, ny = -dy / range, dx / range end
	out.half = half
	out.lx, out.ly = tx - nx * half, ty - ny * half
	out.rx, out.ry = tx + nx * half, ty + ny * half
	return out
end

-- ---------------------------------------------------------------------------
-- The launch (once per throw)

-- An error e against a target half width h: inside the target it counts
-- inGain of itself; outside, the part beyond the edge counts in full. The two
-- meet at the edge (continuous).
function plan.shrink(e, h, inGain)
	if e >= -h and e <= h then return e * inGain end
	if e > 0 then return h * inGain + (e - h) end
	return -h * inGain + (e + h)
end
local shrink = plan.shrink

local NO_OPTS = {}

-- Which side of the range [lo, hi] v is on: -1, 0, 1.
local function side(v, lo, hi)
	if v < lo then return -1 end
	if v > hi then return 1 end
	return 0
end

-- Short bowls rise when overpowered. As the hand moves down into a drive,
-- ease that lift away with the flip. Timing, speed and shake still count.
-- The session checks the same relationship against the recorded swing.
function plan.shortLoft(sol, loft, back)
	if sol.loftShare and sol.loftShare ~= 1 then loft = loft * sol.loftShare end
	local past = back - sol.powerHi
	if past > 0 and sol.nearShare and sol.nearShare > 0 then
		loft = loft + flight.tune.nearOverLoft * past * sol.nearShare * (1 - driveEase(sol.release))
	end
	return loft
end

-- II.B.1 allows a straight baton from an advantage line at field Kubbs.
-- The recorded tilt still checks the hand and stroke. With a locked level
-- grip it describes no actual rotation. Only the solved grip and the
-- pitch before the throw can establish this exception.
function plan.batonLegal(sol, launch, setup)
	if abs(launch.tilt) <= plan.tune.legalTiltDeg then return true end
	if not plan.flatBaton(sol, launch.speed) or not flight.levelGrip(launch.tumble, launch.tip) then return false end
	if not setup or not setup.forwardY or setup.forwardY <= setup.lineY then return false end
	local other = setup.side == "A" and "B" or "A"
	for _, p in ipairs(setup.items or setup.pieces) do
		if p.kind == "kubb" and p.role == "field" and p.half == other and not p.toppled then
			return true
		end
	end
	return false
end

-- The launch for swing result `r` against the solution `sol`. r: back,
-- releaseAngle, flickFrac, smoothness, shake, pull (+1 / -1), how ("stopped"
-- or "sky"). opts = { projectile, tilt (planned degrees, a baton), spin
-- (planned taps, a kubb: + rolls right), level, nerves, handTilt, arcOnly, setup } (projectile and
-- level default to the solution's; nerves: nil or false none, true draws
-- them from a stream seeded by the swing and the plan (plan.swingSeed: a
-- player's throw), or a stream (plan.rng: the computer's own) to draw them
-- from; two normals either way; handTilt: nil, or a baton's sideways tilt in degrees
-- that replaces the shake's, the computer's hand with its tilt apart, 2026-11-28; a
-- person's throw never has one). With arcOnly, use the solved loft and
-- release pose at every power and stop. Timing moves the line only.
-- Fills and returns `out`:
--   speed, loft, swivel, tilt, tumble   the launch (world.launchBaton's arguments)
--   legal      false for a helicopter (batonLegal, using setup for a straight field throw)
--   powerV     -1 short, 0 on, 1 long: the power the throw got (backswing times flick)
--              against the power target; -2 slow: the backswing was enough, the flick was not
--   releaseV   -1 early, 0 on, 1 late (low/on/high on the crank)
--   steady     shake under steadyBelow
--   over       how much overpowering multiplied the shake's costs (0 = none)
--   back, release   the effective backswing and release after the target's forgiveness
--   sideDeg    degrees off the planned line, + = right: the shake's pull and the nerves
--   lenShare   the nerves' length error, a share of the throw (the speed is scaled by
--              sqrt(1 + lenShare), so the carry by about 1 + lenShare)
--   sideM, lenM   the same in metres at the plan's distance (sol.dist)
--   sdSide, sdLen  the nerves' sds this throw had (plan.nervesSd)
--   sideV      -1 pulled left, 0 straight, 1 pulled right (sideM against straightM)
--   lenV       -1 short, 0 on, 1 long by the nerves alone (lenM against longM)
--   tumble     a baton's turn rate (rad/s): the plan's, times the flick, plus a third
--              nerves draw of sdTurns turns over the planned flight (plan.tune "the baton's tumble")
--   tip        a baton planned square (sol.square): how far (rad) it leans forward from
--              upright as it leaves the hand, plan.releaseTip of the release as it counts
--              (world.batonLaunchState's tip; the action's launch.tip). nil otherwise.
--              With the arm's release (sol.arm, plan.armFor, 1.8.0) the arm's angle at the
--              measured stop (plan.armTip), and tumble the arm's rate for the launch's speed
--              (plan.armRate), each plus the plan's wrist (sol.wristAngle, sol.wristRate)
-- For a kubb also noseDown, rollLand, spin (rad/s), wobble, jerk
-- (drill.body: world.launchDrill's arguments after the loft and speed);
-- tumble is 0 and tilt is only the shake's.
function plan.launch(sol, r, opts, out)
	local t = plan.tune
	opts = opts or NO_OPTS
	local lv = levelOf(opts.level or sol.level)
	local kubb = (opts.projectile or sol.projectile) == "kubb"
	local shake = r.shake or (1 - (r.smoothness or 1))
	local pull = (r.pull or 1) < 0 and -1 or 1
	local flick = r.flickFrac or 1
	local back = r.back or 0
	-- power: the backswing, forgiven inside the target, sets the speed; the
	-- flick delivers its share of it
	local effBack = sol.back + shrink(back - sol.back, lv.powerHalf, lv.inGain)
	out.speed = plan.speedFor(effBack) * flick
	-- A crank sets elevation at the stop. With a separate ARC slider the
	-- stop is timing alone. Keep it for the lateral pull and the verdict.
	local rel = r.releaseAngle or sol.release
	if r.how == "sky" then
		if rel < 180 then rel = 180 end
		rel = rel + t.skyExtraDeg
	end
	if rel < 0 then rel = 0 end
	local effRel = sol.release
	if opts.arcOnly then
		out.loft = sol.loft
	else
		effRel = sol.release + shrink(rel - sol.release, lv.releaseHalf, lv.inGain)
		out.loft = plan.launchLoft(sol.release, effRel, kubb)
		if not kubb then out.loft = plan.shortLoft(sol, out.loft, back) end
	end
	-- overpower: every 30 degrees past the power target multiplies the shake's costs
	local past = back - sol.powerHi
	local m = 1 + lv.overGain * (past > 0 and past or 0) / t.overPerDeg
	local sc = plan.shakeCounts(shake, lv) -- a person's steady shake is forgiven (plan.meters)
	local se = sc * lv.shakeGain * m -- the shake as it counts
	local shakeTilt = t.shakeTiltDeg * se
	-- sideways and along: the shake's pull (the swing's roughness, one way)
	-- and the nerves (two seeded draws, either way: opts.nerves)
	local zs, zl, zt = 0, 0, 0
	local nv = opts.nerves
	if nv and not lv.meter then
		local rng = type(nv) == "table" and nv or plan.rng(swingSeed(sol, r))
		zs, zl = rng.normal(1), rng.normal(1)
		if not kubb then zt = rng.normal(1) end
	end
	local sdSide, sdLen = plan.nervesSd(lv, plan.nervesBack(sol, effBack, kubb), shake, m, kubb)
	local sideDeg = pull * t.lateralDeg * se + zs * sdSide
	-- a person's throw: the release sets the line off too (plan.releasePull; a baton's
	-- past its bar since 0.13, inside it and a thrown kubb's since 1.3.0)
	if lv.pullPerDeg then sideDeg = sideDeg + plan.releasePull(lv, rel - sol.release, sol.dist) end
	local len = zl * sdLen
	if len < t.lenMin then len = t.lenMin end
	out.speed = out.speed * sqrt(1 + len)
	out.swivel = sol.swivel + rad(sideDeg)
	local dist = sol.dist or 0
	local sideM, lenM = tan(rad(sideDeg)) * dist, len * dist
	out.sideDeg, out.lenShare, out.sideM, out.lenM = sideDeg, len, sideM, lenM
	out.sdSide, out.sdLen = sdSide, sdLen
	out.sideV = side(sideM, -t.straightM, t.straightM)
	out.lenV = side(lenM, -t.longM, t.longM)
	-- the power verdict goes by what the throw got: the backswing times the
	-- flick (Jamie's first play-test throw, 2026-11-15: back on the target, a
	-- 534 deg/s flick, 2.6 m of an 8 m throw, and the verdict said ON). Short
	-- of the target with the backswing on it or past it is a slow flick: -2.
	local got = plan.backForSpeed(plan.speedFor(back) * flick)
	local pv = side(got, sol.powerLo, sol.powerHi)
	if pv < 0 and back >= sol.powerLo then pv = -2 end
	out.powerV = pv
	out.releaseV = r.how == "sky" and 1 or side(r.releaseAngle or sol.release, sol.releaseLo, sol.releaseHi)
	out.steady = shake < t.steadyBelow
	out.over = m - 1
	out.back, out.release = effBack, effRel
	if kubb then
		out.tilt = pull * shakeTilt
		out.legal = true
		out.tumble = 0
		drill.body(1 - se, pull, (opts.spin or 0) * t.spinPerStep, out, out.loft)
		out.scatter = lv.meter and 0 or (lv.drillScatter or 1)
	else
		-- the hand's own sideways tilt (opts.handTilt, signed degrees: the computer's with its
		-- tilt apart from the shake, autothrow.tune.tiltApart) in place of the shake's
		local ht = opts.handTilt
		local tilt = (opts.tilt or 0) + (ht or pull * shakeTilt)
		-- the arm's release (1.8.0): the swing plane's own tilt, as a touch stroke measured it
		-- (r.cantDeg, session/touch: the finger's sideways path at the release), cants the
		-- baton too; the line is not moved by it. Nothing forgiven, no bound
		out.cant = nil
		if sol.arm and r.cantDeg then
			out.cant = r.cantDeg
			tilt = tilt + r.cantDeg
		end
		out.tilt = tilt
		-- the release's tumble: the plan's rate (a solve without one: worked
		-- out here), the flick's share of it, and the nerves' turns
		local rate, T = sol.tumble, sol.flightT
		if not rate then
			local v, l = sol.speed or out.speed, sol.loft or out.loft
			T = plan.flightTime(v, l, sol.aimZ, sol.law)
			rate = plan.tumbleFor(v, l, T, lv)
		end
		local rangeFactor = math.min(1.5, math.max(0.5, (sol.dist or 8) / 8))
		local sdT = (lv.tumbleSd or 0) * rangeFactor * (1 + t.roughGain * shake) * m
		local turnError = T and T > 0 and zt * sdT * 2 * pi / T or 0
		rate = rate * flick + turnError
		if rate < t.tumbleMin then rate = t.tumbleMin end
		out.tumble, out.sdTurns = rate, sdT
		-- the square arrival (plan.squareFor, a plan that has it): the baton leans as the
		-- hand let go of it, at the release as it counts (plan.releaseTip); else nil, the
		-- hand's own lean (flight.handAt) as before
		out.tip = sol.square and plan.releaseTip(effRel) or nil
		if sol.arm then
			-- the arm's release (plan.armFor, 1.8.0): the lean is the arm's angle where the swing
			-- stopped (the measured stop, before the bars' forgiveness and a sky ball's extra) and
			-- the turn the arm's rate for the speed the baton leaves with, each plus the wrist's
			-- setting the plan chose (sol.wristAngle, sol.wristRate). Nothing forgiven, no
			-- draw: the same swing, the same baton
			-- ARC also fixes the planned wrist pose, so timing cannot change the tip.
			local stop = opts.arcOnly and sol.release or r.releaseAngle or sol.release
			if stop < 0 then stop = 0 end
			out.tip = plan.armTip(stop) + (sol.wristAngle or 0)
			out.tumble = plan.launchRate(sol, out.speed)
			out.sdTurns = 0
		end
		out.legal = plan.batonLegal(sol, out, opts.setup)
	end
	if kubb then out.tip = nil end
	return out
end

-- Final release for both sides of the timed game. The plan already
-- contains the active meter and ARC. Any skill error has to be present
-- in a control before this call.
function plan.timedLaunch(sol, swing, tilt, spin, setup)
	return plan.launch(sol, swing, { projectile = sol.projectile, arcOnly = true,
		tilt = tilt, spin = spin, setup = setup }, {})
end

local POWER = { [-2] = "SLOW", [-1] = "SHORT", [0] = "ON", [1] = "LONG" }
local TIMING = { [-1] = "EARLY", [0] = "ON TIME", [1] = "LATE" }
local RELEASE = { [-1] = "LOW", [0] = "ON", [1] = "HIGH" }

local SIDE = { [-1] = "PULLED LEFT", [0] = "STRAIGHT", [1] = "PULLED RIGHT" }

-- The HUD's verdicts after a throw, a word each: power (SLOW, SHORT, ON, LONG),
-- release (EARLY, ON TIME, LATE or crank LOW, ON, HIGH), steadiness (STEADY, SHAKY) and which way it went
-- (plan.sideText).
function plan.verdictText(out, arcOnly)
	local release = arcOnly and TIMING or RELEASE
	return POWER[out.powerV or 0], release[out.releaseV or 0], out.steady and "STEADY" or "SHAKY",
		SIDE[out.sideV or 0]
end

-- Which way a throw went (sideV: -1, 0, 1): PULLED LEFT, STRAIGHT, PULLED RIGHT.
function plan.sideText(sideV)
	return SIDE[sideV or 0] or SIDE[0]
end

tw.plan = plan
