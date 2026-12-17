-- Choose: which play, and why (docs/notes/computer-player.md, "Four parts"). For a
-- match setup it reads the pitch (core/read), makes the choices the computer makes and
-- returns them as an intent the hand (core/autothrow) can throw, with the reason:
--
--   local d = cpu.decide(s, r, level)
--   -- d = { kind = "toss" | "baton",
--   --       intent = toss:  { tx, ty (the spot, view frame), basket (-1 left, 1 right),
--   --                         spin (taps, + right), arc, standY (the line stood on) }
--   --                baton: { on (the piece's id), tx, ty (the aim point), aimZ,
--   --                         standY, stance = { x, y }, arc },
--   --       why = { play = an id in core/plays (nil when no play covers it),
--   --               facts = { ... } } }
--   cpu.text(d.why)   -- the play's sentence with its facts in it
--
-- 0.11.1 cut it out of autothrow.choose with no change in play: the same choices in the
-- same order, and the same draws from r (the basket's coin on a tie, nothing else).
-- 0.12.0 adds two plays (cpu.tune: field.line, inkast.depth) and still draws nothing
-- else: a level knows a play or does not. 1.5.0 gives Choose a stream of its own
-- (cpu.tune.stream): the basket's coin was drawn from the throw's stream, so a decision that
-- changed (a coin drawn or not) shifted every later swing of a match played on one stream
-- (the Gym's, tools/physmatch.lua) against the rule "Choose draws from its own random stream,
-- never the throw's" (docs/notes/computer-player.md). cpu.decide forks it from r (r.fork:
-- seeded from where r stands and Choose's purpose, drawing nothing from r), so it is the
-- same on every client, and the throw's draws are the same whatever Choose draws.
-- cpu.last is the last decision made, for a host that wants the reason beside a throw;
-- autothrow.choose's result does not carry it, since that table reaches the session's
-- actions and recordings.
import "core/tw"
import "core/throwplan"
import "core/drill"
import "core/read"     -- before autothrow: read finishes loading it (core/read's note)
import "core/autothrow"
import "core/plays"
import "core/raising"

local plan, autothrow, read, plays = tw.plan, tw.autothrow, tw.read, tw.plays

local cpu = {}

-- The plays added in 0.12.0 (docs/notes/computer-player.md, "How a play gets in"), each
-- switched by level (1: the level knows it, 0: it does not) and off entirely by on = 0,
-- so the Gym can play a level with and without (`--set cpu.tune.line.pro=0`). A level
-- not named does not know the play. Each play's numbers sit beside its switches.
cpu.tune = {
	-- Choose's own random stream (1.5.0): on = 1 forks it from the throw's (r.fork with this
	-- purpose); on = 0 draws from r itself, as before 1.5.0 (the 0.11 fixture's engine). A
	-- stream without fork (a test's counting stream) is drawn from directly
	stream = { on = 1, purpose = 0x43686F6F },
	-- field.line: stand where the kubbs line up (core/cpu lineChoice)
	line = {
		on = 1, beginner = 0, club = 0, pro = 1,
		carry = 1,       -- a lane's worth: 1 + carry x (kubbs in it - 1), times the chance of
		                 -- hitting its front kubb: 1 counts every kubb in the lane as taken
		hitHalf = 0.06,  -- m either side of the front kubb's line that hits it (plan.tune.straightM)
		reach = 0.6,     -- m: a pair of kubbs further apart than laneDeep + this proposes no stance
		step = 0.35,     -- m along the line: the steps tried either way when straight behind is no good
		weigh = 1,       -- 1: count the kubbs behind the front one as raise.par weighs a pair
		                 -- (read.lineLane's w); 0: the lane's count less one
	},
	-- field.drive (built switched off in 0.16.0, on at club and pro in 0.18.0): every baton
	-- on a person's default line (plan.arcFor: the drive close in, as before at 8 m)
	-- instead of the line before (plan.sharedArcFor). Built first for a close group only
	-- (another standing field kubb within 45 cm, the front one within 5 m); the line for
	-- every baton beat that side against side, 56.0% at club and 55.0% at pro
	-- (docs/reference/plays/field.md field.drive). Beginner does not know it
	drive = {
		on = 1, beginner = 0, club = 1, pro = 1,
	},
	-- inkast.depth: lay the kubbs one behind another down the baton's path (core/cpu depthSpot).
	-- Pro only: it made club stronger and moved club away from real play (longer games,
	-- more doubles), so club plays as 0.11.2 did until it is retuned as a whole (Jamie,
	-- 2026-11-21; docs/notes/gym.md, "The attacker's plays")
	depth = {
		on = 1, beginner = 0, club = 0, pro = 1,
		gap = 0.04,      -- m between a kubb's front face and the next kubb's back face
		run = 4,         -- kubbs in one column before the next starts beside it (laneDeep holds four)
		x = 0,           -- m from the middle the first column lies at; 0: the basket's (basketX)
		back = 0,        -- m past the basket the first kubb of an empty basket rests
		front = 4.15,    -- m from the baseline (4.35 until 1.2.0): no kubb of a column nearer the centre line than
		                 -- this, and an empty basket's first kubb rests deep enough that a full
		                 -- column fits behind it. The other team's columns stand in the
		                 -- thrower's own half by the same corner (the baskets face each other):
		                 -- two columns grown to the centre line stand a hand apart, and a baton
		                 -- at the far one's front kubb touches the near one (II.B.11, forfeit)
	},
	-- field.king (built switched off in 1.4.3, on at every level in 1.5.0): no baton at a field or base kubb on a line that
	-- passes within reach of the king (toppling it before the field is cleared loses the
	-- game, I.D) or over a field kubb of the thrower's own half (II.B.11). When the level's
	-- own line is not safe (read.kingMargin), the whole throwing line is searched for a safe
	-- stance at the same kubb, then at the others (core/cpu kingWide). The king's reach
	-- across the line, by where along it the king stands (read.kingMargin), was measured with
	-- the baton thrown at club and pro from stances along the baseline at a kubb 0.3 to 2 m
	-- from the king, 60 throws each: a kubb short of the king or past it, and the king toppled
	-- in under about 5 in 100 at these clearances. Switched on at every level in 1.5.0, after
	-- the Gym played it side against side (docs/reference/plays/field.md field.king): with a
	-- field kubb straight behind the king 0.3 m on, the king toppled 54/85/99 times in 100 at
	-- beginner/club/pro off and 18/18/12 on (0.6 m: 41/56/75 against 5/4/0); the side with it
	-- on scored 51.0% at beginner, 54.7% at club and 49.2% at pro (300 seeds both ways). The
	-- position is rare between computers and common against a person who throws kubbs near
	-- the middle
	king = {
		on = 1, beginner = 1, club = 1, pro = 1,
		shortFar = 0.12,   -- m across: a king this far or more short of the aim point (shortFrom) ...
		shortFrom = 1.0,
		shortNear = 0.3,   -- ... rising to this at the aim point
		past = 0.4,        -- m across: a king beyond the aim point, up to pastFull past it (the baton
		pastFull = 1.0,    -- and the kubb it strikes carry on) ...
		tail = 0.18,       -- ... falling to this at pastTo, held to pastEnd; beyond that, out of reach
		pastTo = 1.5,
		pastEnd = 2.5,
		step = 0.15,       -- m between the stances tried along the throwing line (its whole width)
	},
}

-- Does level lname know play `name` of cpu.tune?
local function knows(name, lname)
	local p = cpu.tune[name]
	return p.on ~= 0 and (p[lname] or 0) ~= 0
end
cpu.knows = knows

-- The level a throw is made at: the one given, else the thrower's, else
-- autothrow.tune.level (and that when either is not a name).
function cpu.levelName(s, level)
	local t = autothrow.tune
	local lname = level or (s.thrower and s.thrower.level) or t.level
	if type(lname) ~= "string" then lname = t.level end
	return lname
end

-- inkast.corner: which basket a toss goes to, -1 (left, view frame) or 1 (right): the
-- one with more field kubbs of the far half within basketNear of it, so a turn's kubbs
-- group (Jamie, 2026-11-14). A tie is a coin from r (Choose's own stream, from 1.5.0: cpu.decide),
-- the only draw a decision makes.
-- Returns the side, the field kubbs near it and near the other, and whether it was the
-- coin.
function cpu.basket(s, r)
	local left, right = read.basketCounts(s)
	if left > right then return -1, left, right, false elseif right > left then return 1, right, left, false end
	return (r.next() < 0.5) and -1 or 1, left, right, true
end

-- inkast.roll, as 0.10 did it (2026-11-16, Jamie: "good drillers roll into other kubbs
-- because it is impossible to stop that much energy with just the ground and grass").
-- Once a kubb of the far half lies near the basket, a drill is aimed so that it would
-- rest intoShort in front of a lying kubb's near face, in that kubb's lane: the half of
-- the run-ons that would carry it on are stopped by the kubb, so the two end together.
-- A line (fewer than clusterFrom kubbs this turn): the front kubb of the group nearest
-- the basket, so the line grows toward the thrower. A cluster: in front of whichever
-- lying kubb leaves the aim nearest the group's middle, so the kubbs pile round it. nil
-- when no lying kubb is near the basket, or no aim in front of one is clear. Otherwise
-- x, y and the kubb it is aimed in front of.
local function intoSpot(s, t, bx, by, shortLying)
	local cluster = (s.of or 0) >= t.clusterFrom
	local n, cx, cy = read.lyingNear(s, bx, by)
	if n == 0 then return nil end
	local best, bestX, bestY, bestP
	for _, p in ipairs(s.pieces) do
		if p.role == "field" and p.half ~= s.side and p.toppled and read.inNow(p) and read.nearBasket(p, bx, by) then
			-- the kubb's half extent along the throw (it lies along its angle)
			local a = p.pose and p.pose.angle or 0
			local ca, sa = math.cos(a), math.sin(a)
			if ca < 0 then ca = -ca end
			if sa < 0 then sa = -sa end
			local ext = 0.075 * sa + 0.035 * ca
			local x, y = p.x, p.y - ext - t.intoShort
			-- clear of every other kubb (this one is the backstop: the aim
			-- sits in its own clear ellipse on purpose)
			if read.spotClear(s, x, y, shortLying, p) then
				local cost
				if cluster then
					local ex, ey = x - cx, y - cy
					cost = ex * ex + ey * ey
				else
					-- the front of the group: least y, then nearest the basket across
					local ex = x - bx
					cost = y * 100 + ex * ex
				end
				if not best or cost < best - 1e-9 then best, bestX, bestY, bestP = cost, x, y, p end
			end
		end
	end
	if not best then return nil end
	return bestX, bestY, bestP
end

-- inkast.depth (0.12.0; kn-drill-2012 p3.13, p4.13, p5.13; yt-Io-rxbSB3Ns 1:13, 1:30):
-- the kubbs lie one behind another down the baton's path, a column along the throw. A
-- drill flies nose first from straight behind its mark, so it lies along the throw, and a
-- defender can raise a lying kubb only onto one of its two ends, along its length: kubbs
-- lying end to end in one lane stand in that lane whichever ends the defender picks, a
-- shape raise.par cannot take apart (raising.parExposure counts each pair as one behind
-- the other, however it stands them). The first kubb rests in the basket (at depth.x
-- across when set, depth.back past it). Each later one is aimed to rest depth.gap in
-- front of the front kubb of a column, with the same dead landing and roll as the row
-- (inkast.roll: the spin toward the sideline, the plan aiming short of the spot by the
-- run on and to the side by the roll), so a kubb that runs on is stopped by the one
-- behind it. A column holds depth.run kubbs (four fill the computer's laneDeep); then the
-- next column starts flank to flank with the innermost column's back kubb, on its inner
-- side, and grows forward beside it. The column nearest the basket across is built first.

-- How far a kubb lying at angle a reaches across (x) and along (y) from its centre.
local function extents(p)
	if not p.toppled then return 0.035, 0.035 end
	local a = p.pose and p.pose.angle or 0
	local ca, sa = math.cos(a), math.sin(a)
	if ca < 0 then ca = -ca end
	if sa < 0 then sa = -sa end
	return 0.075 * ca + 0.035 * sa, 0.075 * sa + 0.035 * ca
end

-- Can a drill rest at (x, y), lying along the throw: inside the spot area, on no field
-- kubb of the far half, and with none lying in its lane within `short` in front of it
-- (where it comes down)?
local function depthFree(s, x, y, short, t)
	local ax = x < 0 and -x or x
	local minY = t.spotMinY
	if cpu.tune.depth.front > minY then minY = cpu.tune.depth.front end
	if ax > t.spotMaxX or y < s.lineY + minY then return false end
	for _, p in ipairs(s.pieces) do
		if read.farField(s, p) then
			local ex, ey = extents(p)
			local dx, dy = p.x - x, p.y - y
			if dx < 0 then dx = -dx end
			if dx < ex + 0.03 then
				if dy < ey + 0.07 and dy > -(ey + 0.07) then return false end
				if dy < 0 and -dy < ey + 0.075 + short then return false end
			end
		end
	end
	return true
end

local function depthSpot(s, side, ik, t)
	local dt = cpu.tune.depth
	local bx = side * ((dt.x ~= 0) and dt.x or t.basketX)
	local by = s.lineY + (ik.basketY or t.basketY) + dt.back
	-- where a drill comes down in front of its rest: its run on at this spin, at least
	-- spotShortLying (a kubb lying there is in its way)
	local short = tw.drill.slideFor(plan.loftFor(plan.arcFor("drill")), s.surface, ik.spin * plan.tune.spinPerStep)
	if short < t.spotShortLying then short = t.spotShortLying end
	-- the turn's kubbs lying near the basket (within half a metre across, a metre along)
	local best, bestX, bestY, bestP
	local inner, n = nil, 0
	for _, p in ipairs(s.pieces) do
		if read.farField(s, p) and p.toppled and read.inNow(p) and math.abs(p.x - bx) < 0.5 and math.abs(p.y - by) < 1 then
			n = n + 1
			if not inner or side * p.x < side * inner.x then inner = p end
			-- the column it heads: kubbs lying within 4 cm across of it
			local col = 0
			for _, q in ipairs(s.pieces) do
				if read.farField(s, q) and q.toppled and read.inNow(q) and math.abs(q.x - p.x) < 0.04 and math.abs(q.y - by) < 1 then col = col + 1 end
			end
			if col < dt.run then
				local _, ey = extents(p)
				local x, y = p.x, p.y - ey - dt.gap - 0.075
				if depthFree(s, x, y, short, t) then
					-- the column nearest the basket across, then its front
					local cost = math.abs(x - bx) * 100 + y
					if not best or cost < best - 1e-9 then best, bestX, bestY, bestP = cost, x, y, p end
				end
			end
		end
	end
	if n == 0 then
		-- deep enough for a full column (of the kubbs in hand, up to run) in front of it
		local k = (s.of or 1) - (s.n or 1) + 1
		if k > dt.run then k = dt.run end
		local y0 = s.lineY + dt.front + (k - 1) * (0.15 + dt.gap)
		if y0 > by then by = y0 end
		return bx, by, "depth"
	end
	if best then return bestX, bestY, "depth", bestP end
	-- every column full: the next starts beside the innermost column's back kubb
	local back = inner
	for _, q in ipairs(s.pieces) do
		if read.farField(s, q) and q.toppled and read.inNow(q) and math.abs(q.x - inner.x) < 0.04 and q.y > back.y and math.abs(q.y - by) < 1 then back = q end
	end
	local x, y = back.x - side * t.rowStep, back.y
	if depthFree(s, x, y, short, t) then return x, y, "column", back end
	return inner.x - side * t.rowStep, inner.y, "row", inner
end

-- How deep a row's later kubb, laid beside one lying at depth y, is aimed (1.3.0,
-- autothrow.tune.inkast rowCap; inkast.first, inkast.roll): at y, but with rowCap on no
-- deeper than rowPast past the basket's depth by, so a kubb that ran on is not copied by
-- the next. One aimed short of it lands in front and runs on toward it, the kubb already
-- down its backstop. (A pro column is laid deep on purpose and grows forward; it is not
-- capped.)
local function rowDepth(ik, by, y)
	if (ik.rowCap or 0) ~= 0 then
		local cap = by + (ik.rowPast or 0)
		if y > cap then return cap end
	end
	return y
end

-- inkast.corner, inkast.first and inkast.roll. Count every far field
-- kubb already out there, including those awaiting judgment, exactly once.
-- A pickup leaves the pitch and is back in hand. Work off the closest
-- raiseable marker to the original corner, never follow a long bounce.
local function cornerSpot(s, side)
	if s.surface ~= "grass" or not s.roundOf or not s.roundN then return end
	local total = s.roundOf - s.roundN + 1
	local x, y = 2.30, s.lineY + 4.12
	local anchor, best
	for _, p in ipairs(s.pieces) do
		if read.farField(s, p) then
			total = total + 1
			local dx, dy = side * p.x - x, p.y - y
			local d = dx * dx + dy * dy
			if p.toppled and d < 0.09 and (not best or d < best - 1e-9) and read.inNow(p) then
				anchor, best = p, d
			end
		end
	end
	if total ~= 6 and total ~= 7 then return end
	if s.rethrow then return side * 1.95, s.lineY + 4.55, "basket" end
	if not anchor then return side * x, y, "basket" end
	-- Aim one width inside the marker. Keep both the sideline margin and
	-- the shallow depth even when the nearest marker has run on.
	x = math.max(2.16, math.min(2.30, side * anchor.x - 0.07))
	y = math.max(y, math.min(y + 0.08, anchor.y))
	return side * x, y, "row", anchor
end

-- Where a toss to basket `side` should rest (view frame), for the level's inkast entry
-- ik (autothrow.tune.inkast; nil for a level it does not name). Returns x, y, how it was
-- chosen ("basket", "row", "into", "clear") and the lying kubb it goes beside (row and
-- into).
--   group 0 (beginner): the basket itself.
--   row (club; pro too with inkast.depth off; 0.11): flank to flank with the innermost kubb lying by the basket.
--   otherwise (0.10, and a level ik does not name): into the group (intoSpot) when
--   tune.into is on, else the clear spot nearest the basket on a small grid (tune.spot*):
--   not on a kubb and with none in the lane it comes down and runs on in (a drill lands
--   short of its spot by its run on, so a kubb already down just past the spot is its
--   backstop). Nearest counts a step along the throw as little against one across (a
--   line along the throw) when the turn has fewer than clusterFrom kubbs to throw, else
--   the same (a cluster). The basket itself when every spot is taken.
function cpu.spot(s, side, ik, lname)
	if lname == "pro" and ik and ik.corner == 1 then
		local x, y, how, beside = cornerSpot(s, side)
		if x then return x, y, how, beside end
	end
	local t = autothrow.tune
	local bx, by = side * t.basketX, s.lineY + ((ik and ik.basketY) or t.basketY)
	if ik and ik.group == 0 then return bx, by, "basket" end
	if ik and lname and knows("depth", lname) then return depthSpot(s, side, ik, t) end
	if ik and ik.row ~= 0 then
		-- inkast.roll: rest flank to flank with the innermost kubb lying by the basket, on
		-- its inner side. The plan lands it short of that across and its spin rolls it
		-- in (drill.rollFor)
		local best = read.innermostLying(s, side)
		if best then return best.x - side * t.rowStep, rowDepth(ik, by, best.y), "row", best end
		return bx, by, "basket"
	end
	local best, bestX, bestY
	local costY = ((s.of or 0) >= t.clusterFrom) and t.spotCostYCluster or t.spotCostY
	local shortLying = tw.drill.slideFor(plan.loftFor(plan.arcFor("drill")), s.surface)
	if shortLying < t.spotShortLying then shortLying = t.spotShortLying end
	if t.into ~= 0 then
		local ix, iy, ip = intoSpot(s, t, bx, by, shortLying)
		if ix then return ix, iy, "into", ip end
	end
	for i = -t.spotCols, t.spotCols do
		for j = -t.spotRows, t.spotRows do
			local x, y = bx + i * t.spotStepX, by + j * t.spotStepY
			if read.spotClear(s, x, y, shortLying) then
				local cx, cy = i, j * costY
				local cost = cx * cx + cy * cy
				if not best or cost < best - 1e-9 then best, bestX, bestY = cost, x, y end
			end
		end
	end
	if not best then return bx, by, "basket" end
	return bestX, bestY, "clear"
end

local function decideToss(s, r, lname, t)
	local ik = t.inkast[lname]
	local side, near, other, coin = cpu.basket(s, r)
	local tx, ty, how, beside = cpu.spot(s, side, ik, lname)
	-- inkast.roll: spun to roll toward the sideline (the plan aims short of the spot by
	-- the roll); a level the inkast table does not name spins drillSpin
	local spin = ik and ik.spin * side or t.drillSpin
	-- from the line a kubb is thrown from: the baseline
	local intent = { tx = tx, ty = ty, basket = side, spin = spin, arc = plan.arcFor("drill"),
		standY = s.lineY }
	-- a kubb aimed beside one already down carries out inkast.roll; one aimed at the
	-- basket or the clear spot nearest it, inkast.corner
	local play = (how == "row" or how == "into") and "inkast.roll" or "inkast.corner"
	if how == "depth" or how == "column" then play = "inkast.depth" end
	local facts = { basket = side < 0 and "left" or "right", near = near, other = other, coin = coin,
		spot = how, beside = beside and beside.id, spin = spin, inHand = s.of, kubb = s.n }
	return { kind = "toss", intent = intent, why = { play = play, facts = facts } }
end

-- The line a baton at piece p is thrown from: as far forward as allowed (the advantage
-- line), never nearer than minRange; the king from the baseline.
local function standY(s, p, t)
	local py = s.kingShot and s.lineY or (s.forwardY or s.lineY)
	if py > p.y - t.minRange then py = p.y - t.minRange end
	if py < s.lineY then py = s.lineY end
	return py
end

-- erf(x) to 1.5e-7 (Abramowitz and Stegun 7.1.26): the chance a normal miss stays inside
-- a half width.
local function erf(x)
	local sx = 1
	if x < 0 then sx, x = -1, -x end
	local u = 1 / (1 + 0.3275911 * x)
	local y = 1 - (((((1.061405429 * u - 1.453152027) * u) + 1.421413741) * u - 0.284496736) * u + 0.254829592) * u * math.exp(-x * x)
	return sx * y
end

-- field.line: the chance a baton thrown range m at level lname passes within hitHalf of
-- its line at the target. The angle's sd is the nerves' (plan.nervesSd at the reach the
-- throw needs, as plan.spread reads it) with the swing's pull added (a mean shake's
-- plan.tune.lateralDeg), so a longer throw from the side counts against a lane.
local function lineHit(range, lname, lt, t)
	-- the hand the baton is thrown with (autothrow.batonHand: tune.apart's scale and nerves
	-- while the tilt is apart, since 1.12.0; the core's swingScale before)
	local sc, lv = autothrow.batonHand(lname)
	local nd = plan.nervesSd(lv, plan.backFor(range), 0, 1, false)
	local pd = plan.tune.lateralDeg * t.shakeMax * 0.5 * sc * (lv.shakeGain or 1)
	local sd = math.tan(math.rad(math.sqrt(nd * nd + pd * pd))) * range
	if sd < 1e-6 then return 1 end
	return erf(lt.hitHalf / (sd * 1.4142135623730951))
end

-- field.line (ko-2017-blasting p1.17, p1.18, p1.20; yt-Io-rxbSB3Ns 1:30): a person moves
-- along the throwing line until two kubbs stand one behind the other, then throws
-- through the front one. For every standing field kubb f the stances tried on line py
-- (inside +/- halfWidth) are: straight behind f (field.roles' stance), and for every
-- other standing kubb g beyond f within laneDeep + reach of it, the point where the line
-- from g through f meets py; and when straight behind is no good, steps along the line
-- either way (`step`, twice). Each is scored by the lane along that line (read.lineLane)
-- and the chance of hitting f from there (lineHit): (1 + carry x behind) x hit, where
-- behind is the kubbs behind f weighed as raise.par weighs a pair (weigh = 1) or counted
-- (weigh = 0). At ten field kubbs that is at most 10 + 45 lane tests (a pair proposes a
-- stance only from the nearer kubb), plus 4 for each kubb whose straight stance is no
-- good, each over the ten kubbs and the pieces. Each front is thrown at from its own line
-- (standY). Returns the best front, its stance x and y, the lane's n, lo and hi (across
-- the line) and its score; nil when no stance is any good.
local function lineChoice(s, pos, lname, t)
	local lt = cpu.tune.line
	local hw = t.halfWidth
	local reach = t.laneDeep + lt.reach
	local best, bx, by, bn, blo, bhi, bscore
	local py
	local function try(f, sx)
		if sx < -hw or sx > hw then return false end
		local n, lo, hi, range, bad, w = read.lineLane(s, pos, f, sx, py)
		if bad or n == 0 then return false end
		local behind = (lt.weigh ~= 0) and w or (n - 1)
		local score = (1 + lt.carry * behind) * lineHit(range, lname, lt, t)
		if not bscore or score > bscore + 1e-9 then
			best, bx, by, bn, blo, bhi, bscore = f, sx, py, n, lo, hi, score
		end
		return true
	end
	for _, id in ipairs(s.targets) do
		local f = pos[id]
		if f and f.role == "field" then
			py = standY(s, f, t)
			local x0 = f.x
			if x0 < -hw then x0 = -hw elseif x0 > hw then x0 = hw end
			if not try(f, x0) then
				-- straight behind is no good (a kubb of its own half by the stance, the king
				-- on the line): a step or two along the line either way
				for k = 1, 2 do
					try(f, x0 - k * lt.step)
					try(f, x0 + k * lt.step)
				end
			end
			for _, id2 in ipairs(s.targets) do
				local g = pos[id2]
				if g and g ~= f and g.role == "field" and g.y > f.y and f.y > py + 1e-6 then
					local dx, dy = g.x - f.x, g.y - f.y
					if dx * dx + dy * dy <= reach * reach then
						-- back along g -> f to the line py
						try(f, f.x - dx * (f.y - py) / dy)
					end
				end
			end
		end
	end
	return best, bx, by, bn, blo, bhi, bscore
end

-- field.king (1.4.3): the stance and aim for a baton at `first` (a field or base kubb) whose
-- own line passes too near the king or a kubb of the thrower's own half. Every stance along
-- that kubb's throwing line (standY, inside +/- halfWidth, `step` apart) is tried; at a field
-- kubb the aim is the middle of its lane along the true line (read.lineLane, as field.line
-- aims) and a stance with a kubb in front of it is passed over. Each safe stance
-- (read.kingMargin at least 0) is scored as field.line scores one: (1 + carry x behind) x
-- the chance of hitting the kubb from there (lineHit); a base kubb by that chance alone. The
-- best safe stance at `first` is taken; when it has none, the best safe stance at any other
-- target of the same kind; when no target has one, the stance whose line passes the king
-- widest (aimed at its centre). At ten field kubbs that is at most 33 stances a kubb, each
-- a margin read over the pieces and, when it could be safe, a lane read and a second margin
-- read. Returns the kubb, the stance x and y, the aim x and y, the lane's
-- n, the margin and whether it is safe; nil when no stance could be read at all.
local function kingWide(s, pos, first, lname, t, kt)
	local hw, lt = t.halfWidth, cpu.tune.line
	local steps = math.floor(2 * hw / kt.step + 0.5)
	if steps < 1 then steps = 1 end
	local bf, bx, by, bax, bay, bn, bm, bscore
	local wf, wx, wy, wax, way, wn, wm
	-- (the king's reach steps up from shortNear to past at the aim point, so a line turned a
	-- little can move a king across that step: the prune allows for it)
	local jump = kt.past - kt.shortNear
	if jump < 0 then jump = 0 end
	local function scan(f)
		local py = standY(s, f, t)
		local found = false
		for i = 0, steps do
			local sx = -hw + i * 2 * hw / steps
			-- the margin aimed at the kubb's centre first: the lane's middle is at most
			-- laneHalf across of it, which moves the line at the king by at most that times
			-- the king's reach over the range (and the step in the reach at the aim point), so
			-- a stance that far short cannot be safe and costs no lane read. The widest line is
			-- kept by this margin
			local cx, cy = f.x, f.y - t.batonShort
			local dx, dy = cx - sx, cy - py
			local range0 = math.sqrt(dx * dx + dy * dy)
			local m0 = read.kingMargin(s, sx, py, cx, cy, kt)
			if not wm or m0 > wm + 1e-9 then wf, wx, wy, wax, way, wn, wm = f, sx, py, cx, cy, 1, m0 end
			if range0 > 1e-6 and m0 >= -(t.laneHalf * (1 + kt.pastEnd / range0) + jump) then
				local ax, ay, n, score = cx, cy, 1, nil
				if f.role == "field" then
					local nn, lo, hi, range, _, w, why = read.lineLane(s, pos, f, sx, py)
					if why ~= "front" and nn > 0 and range > 1e-6 then
						local ux, uy = (f.x - sx) / range, (f.y - py) / range
						local mid = (lo + hi) / 2
						ax, ay, n = f.x + uy * mid, f.y - ux * mid, nn
						local behind = (lt.weigh ~= 0) and w or (nn - 1)
						score = (1 + lt.carry * behind) * lineHit(range, lname, lt, t)
					end
				else
					score = lineHit(range0, lname, lt, t)
				end
				if score then
					local m = (ax == cx and ay == cy) and m0 or read.kingMargin(s, sx, py, ax, ay, kt)
					if m >= 0 then
						found = true
						if not bscore or score > bscore + 1e-9 then
							bf, bx, by, bax, bay, bn, bm, bscore = f, sx, py, ax, ay, n, m, score
						end
					end
				end
			end
		end
		return found
	end
	if not scan(first) then
		for _, id in ipairs(s.targets) do
			local f = pos[id]
			if f and f ~= first and f.role == first.role and not f.toppled then scan(f) end
		end
	end
	if bf then return bf, bx, by, bax, bay, bn, bm, true end
	if wf then return wf, wx, wy, wax, way, wn, wm, false end
	return nil
end

local function decideBaton(s, t, lname)
	local pos = read.byId(s)
	local target = pos[s.targets[1]]
	-- the nearest target to the line
	for _, id in ipairs(s.targets) do
		local p = pos[id]
		if p and p.y < target.y then target = p end
	end
	local tx = target.x
	local play, lane
	if target.role == "field" then
		-- field.roles: the lane with the most standing field kubbs; the nearest front on
		-- a tie. Aimed across at the middle of the lane, along at its front kubb
		play, lane = "field.roles", 0
		for _, id in ipairs(s.targets) do
			local f = pos[id]
			if f and f.role == "field" then
				local n, lo, hi = read.lane(s, pos, f)
				if n > lane or (n == lane and f.y < target.y) then
					lane, target, tx = n, f, (lo + hi) / 2
				end
			end
		end
	end
	-- field.line, at a level that knows it: the stance along the line and the front kubb
	-- the baton is likely to take the most from (lineChoice; straight behind each kubb is
	-- one of the stances it weighs). over: the lane field.roles found straight on
	local lx, ly, lscore, lfacts
	if target.role == "field" and knows("line", lname) then
		local f, sx, sy, n, lo, hi, score = lineChoice(s, pos, lname, t)
		if f then
			-- aimed at the front kubb, moved across the line to the middle of the lane
			local ux, uy = f.x - sx, f.y - sy
			local l = math.sqrt(ux * ux + uy * uy)
			local m = (lo + hi) / 2
			lfacts = { over = lane, stanceX = sx, range = l }
			target, lane, lx, ly, lscore = f, n, sx, sy, score
			tx = f.x + uy / l * m
			lfacts.aimY = f.y - ux / l * m
		end
	end
	local ty = lfacts and lfacts.aimY or (target.y - t.batonShort)
	local king = s.kingShot or target.role == "king"
	-- through the piece at its aim height (plan.tune.aimHeightShare), as a
	-- player's circle on a piece is
	local aimZ = plan.aimZFor(king and "king" or "kubb")
	-- as far forward as allowed, never nearer than minRange; the king from the baseline
	local py = standY(s, target, t)
	local st
	if lx then
		st = { x = lx, y = ly }
		-- field.line names itself only when it moved off straight behind the front kubb
		local x0 = target.x
		if x0 < -t.halfWidth then x0 = -t.halfWidth elseif x0 > t.halfWidth then x0 = t.halfWidth end
		if math.abs(lx - x0) > 0.01 then play = "field.line" end
	else
		st = plan.stance(tx, ty, s.lineY, py, t.halfWidth, {})
	end
	-- field.king (1.4.3), at a level that knows it: a line at a field or base kubb that passes
	-- within reach of the king, or over a kubb of the thrower's own half, is moved along the
	-- throwing line, or to another kubb (kingWide). kingClear, the margin of the level's own
	-- line (read.kingMargin: below 0, not safe), is a fact at every level, switched on or not,
	-- with kingBy when it is not safe: "king", or "own" (a kubb of the thrower's own half)
	local kclear, kby, kwide
	if not king and (target.role == "field" or target.role == "base") then
		local kt = cpu.tune.king
		local who
		kclear, who = read.kingMargin(s, st.x, st.y, tx, ty, kt)
		if kclear < 0 then kby = (who.role == "king") and "king" or "own" end
		if kclear < 0 and knows("king", lname) then
			local f, sx, sy, ax, ay, n, m, safe = kingWide(s, pos, target, lname, t, kt)
			if f and (safe or m > kclear) then
				kwide = { safe = safe, margin = m, retarget = f ~= target and f.id or nil }
				target, tx, ty, lane, py = f, ax, ay, n, sy
				st = { x = sx, y = sy }
				lx, ly = sx, sy
				play = "field.king"
			end
		end
	end
	-- the default arc for the distance: the line a person's followed until 0.16 (plan.sharedArcFor)
	local dx, dy = tx - st.x, ty - st.y
	local dist = math.sqrt(dx * dx + dy * dy)
	local arc = plan.sharedArcFor(dist)
	-- field.drive, at a level that knows it: a person's default line. It names itself at a
	-- field kubb when the arc is a drive (under the knee), unless field.line moved the stance
	local drive = false
	if knows("drive", lname) and not king then
		arc = plan.arcFor("baton", dist, s.law)
		drive = target.role == "field" and not king and arc < plan.tune.driveKneeDeg
		if drive and play ~= "field.line" and play ~= "field.king" then play = "field.drive" end
	end
	local intent = { on = target.id, tx = tx, ty = ty, aimZ = aimZ, standY = py, stance = st, arc = arc }
	local facts = { on = target.id, target = king and "king" or target.role, targets = #s.targets, lane = lane }
	if lfacts then
		facts.over, facts.stanceX, facts.range, facts.score = lfacts.over, lx, lfacts.range, lscore
	end
	if drive then facts.drive = true end
	if kclear then facts.kingClear, facts.kingBy = kclear, kby end
	if kwide then
		-- kingSafe false: no stance at any target was safe, and this one passes widest
		facts.stanceX, facts.kingMargin, facts.kingSafe, facts.retarget = lx, kwide.margin, kwide.safe, kwide.retarget
		facts.wide = kwide.retarget and "another kubb" or "along the line"
	end
	return { kind = "baton", intent = intent, why = { play = play, facts = facts } }
end

-- The decision for match setup s (view frame) at level (a tw.plan level name; default
-- the thrower's, then autothrow.tune.level). Tosses: the basket (inkast.corner) and the
-- spot in it (inkast.roll), drilled from the baseline. Batons: the nearest live target,
-- at a field the lane with the most kubbs (field.roles), stood behind as far forward as
-- allowed. Draws only for the basket's coin, from a stream of its own forked from r
-- (cpu.tune.stream, 1.5.0): r, the throw's stream, is left where it stood.
function cpu.decide(s, r, level)
	local t = autothrow.tune
	local lname = cpu.levelName(s, level)
	local st = cpu.tune.stream
	if st.on ~= 0 and r and r.fork then r = r.fork(st.purpose) end
	local d
	if s.kind == "toss" then d = decideToss(s, r, lname, t) else d = decideBaton(s, t, lname) end
	cpu.last = d
	return d
end

-- ---------- raising (0.12.0) ----------

-- How the computer stands the other team's kubbs, by its level (raise.par; Q7 in
-- docs/reference/QUESTIONS.md, Jamie's decision of 2026-11-21). Pro counts the
-- attacker's batons. Club spreads the kubbs apart: what club players do. A beginner
-- stands them anyhow: `first` (the first end the rules list) stands in for a random end,
-- which needs Choose's own random stream (cpu.tune.stream since 1.5.0, which the raise is
-- not given yet; the throw's stream must not be drawn from for it: docs/notes/computer-player.md, "Rules this design
-- keeps"). A level not named here raises apart.
cpu.raising = { beginner = "first", club = "apart", pro = "par" }

-- A person's side, when the engine raises for it (RAISING: AUTOMATIC) and as the end
-- offered first when the person raises by hand: the engine's best advice.
cpu.advice = "par"

-- The raising policy (a name in tw.raising.policies) of the computer at `level` (default
-- autothrow.tune.level, as a throw's).
function cpu.raisePolicy(level)
	return cpu.raising[cpu.levelName({}, level)] or "apart"
end

-- The computer raises: the choice for decision dec (raising.options) in context ctx
-- (Game:context) at `level`. Returns the index into dec.choices, as a raising policy
-- does, so `function(dec, ctx) return cpu.raise(dec, ctx, level) end` is one. Keeps the
-- decision in cpu.last, as cpu.decide does a throw's:
--   { kind = "raise", intent = { ["end"] = which (1 or 2), choice = the index },
--     why = { play = "raise.par" (nil for a policy that carries out no play),
--             facts = { level, policy, choices, exposure, over, tie } } }
-- exposure is how much the end chosen leaves in line (raising.parExposure, summed), over
-- the most another end would have; tie: they were within raising.tune.parTie, and apart
-- decided. Never on the game, an action or anything hashed.
function cpu.raise(dec, ctx, level)
	local lname = cpu.levelName({}, level)
	local name = cpu.raising[lname] or "apart"
	local i, info = tw.raising.choose(dec, ctx, name)
	local c = dec.choices[i]
	local facts = { level = lname, policy = name, choices = #dec.choices }
	if info then facts.exposure, facts.over, facts.tie = info.exposure, info.over, info.tie end
	cpu.last = { kind = "raise", intent = { ["end"] = c and c.which, choice = i },
		why = { play = (name == "par") and "raise.par" or nil, facts = facts } }
	return i
end

-- The sentence for a decision's reason (why), its {name}s filled from the facts; nil
-- when it names no play. A {name} with no fact of that name is left as it is.
function cpu.text(why)
	local p = why and why.play and plays[why.play]
	if not p then return nil end
	return (p.say:gsub("{(%w+)}", why.facts or {}))
end

tw.cpu = cpu
