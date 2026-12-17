-- The throw scene with the screen taken out (docs/SESSION.md). Pure Lua 5.4.
--
-- This is the Playdate's source/scenes/throw.lua (../../playdate-kubb), taken
-- over line for line where it decides something: the aim (target circle,
-- stance, plan, "stay put"), the plan solve, the swing (core/swing fed the
-- dial's angle stream), the launch (core/throwplan), the world run to rest,
-- the verdicts, the result flag, the cameras (first person, plan view,
-- follow, impact, the half circle) and the computer's arm on the clock.
-- What the Playdate drew is returned as data instead. Where the web differs
-- it says so here and in docs/SESSION.md "Differences from the Playdate":
--   * a throw is computed whole at release (playback.finish) and returned as
--     a recording; the camera for any shown time is a pure function of it;
--   * the target circle and the stance are also set by absolute position
--     (the pointer drags them), not only nudged;
--   * the dial is a pointer: its angle stream is turned into crank changes,
--     and lifting the pointer while swinging forward is the release.
--
-- Everything is in the thrower's view frame (core/frame): the throw is from
-- y = lineY (0) toward +y.
import "core/tw"
import "core/camera"
import "core/frame"
import "core/swing"
import "session/touch"
import "core/flight"
import "core/pitch"
import "core/world"
import "core/body"
import "core/playback"
import "core/quat"
import "session/recording"
import "core/drill"
import "core/throwplan"
import "session/json"
import "session/slice"

local camera, swing, flight, pitch = tw.camera, tw.swing, tw.flight, tw.pitch
local phys, playback, quat, recording = tw.world, tw.playback, tw.quat, tw.web.recording
local drill, plan, body = tw.drill, tw.plan, tw.body
local slice = tw.web.slice
-- The host's tune (tune/<name>.lua, chosen by session.useTune): read when it is used,
-- not when this file loads, since the host chooses it after loading the engine.
local function wtune() return assert(tw.web.tune, "no tune: call useTune first") end

local abs, sqrt, max, min, floor, rad = math.abs, math.sqrt, math.max, math.min, math.floor, math.rad
local fmt = string.format

local throw = {}

-- scenes/throw.lua's tune, the fields the web uses, with the Playdate's
-- values (the pacing fields of the device's flight are not needed: the
-- throw is computed whole).
throw.tune = {
	walkSpeed = 1.2,      -- m/s along the throwing line (keys held)
	halfWidth = 2.5,      -- the line is 5 m wide (DESIGN 2)
	backMax = 3.0,        -- m the player may step back from the throwing line
	snapRadius = 0.25,    -- m: aimAt (snap) puts the circle onto a standing target this near
	fixedAimHeight = true, -- plan the same strike through gaps between targets
	carryArc = true, -- draw the baton through still air with drag
	timedLimit = true, -- keep POWER and RELEASE within the timed throw
	keepNear = 1.0,       -- m: a circle moved by hand stays put for the next throw while a live
	                      -- target stands this near it (else it goes onto the nearest target)
	overDeg = 150,        -- backswing degrees past which the clock shows overpowered (11 o'clock)
	cpuSwingTime = 0.6,   -- s the computer's arm takes on the clock before its throw leaves
	cpuBackShare = 0.6,   -- the share of that spent going back
	lineY = 0,            -- the throwing line: the thrower's baseline
	surface = "grass",    -- the practice pitch
	set = "classic",      -- the practice pitch's kubb set (passed through to the renderer)
	focusSpeed = 4,       -- m/s the impact camera's aim point slews toward the first hit
	frameRadius = 1.5,    -- m from the impact point within which the camera keeps the baton in frame
	swingDeg = 180,       -- the impact camera's half circle round the struck piece ...
	swingTime = 0.8,      -- ... over this many s of shown time from its impact
	drillKeep = 10,       -- drilled kubbs kept on the practice pitch; the oldest goes past this
	markerRadius = 0.25,  -- m: the target circle (0.5 m across, DESIGN 4)
	arc = true,           -- the planned arc shows
	arcPoints = 24,       -- points along the arc, release to landing
	arcSkip = 2,          -- the first points (at the hand, under the camera) are left out
	arcFitFrom = 6,       -- the plan view keeps the arc on screen from this point on
	-- ground impacts (throw.impacts, since 0.14; docs/SESSION.md "Ground impacts")
	impactSpeed = 0.8,    -- m/s: a piece meeting the ground at least this fast is an impact
	impactGap = 0.12,     -- s: a piece's touches within this of its last impact are that impact
	impactMax = 64,       -- impacts kept a throw, at most
	-- The king out of a person's line (2026-12-02; docs/SESSION.md "The king out of the
	-- line"): the aim the engine offers a person in a match keeps the king out of the line
	-- from the stance to a field kubb, and the kubbs thrown in land to one side of it.
	kingAware = true,     -- false: the aim offered as before (a measuring switch)
	kingMargin = 0.05,    -- m past the king's half width and a baton's half length: its reach (throw.kingReach)
	inkastSpread = 0.25,  -- m: how far across the circle a person's kubb thrown in at the middle of the
	                      -- power band comes to rest, at the 90th percentile (tools/kingtrap.lua, 1.12.0's
	                      -- centre-line circle, 671 kubbs: median 0.13, 90th 0.27, 95th 0.35)
}

-- Ground impacts (kubbCall "setImpacts"): while true, throw.fire gathers where each piece
-- met the ground hard into the recording's timeline (`impacts`). Off, no listener is set.
throw.impacts = false

-- The level a thrower record names (s.level: a named player's; s.defaultLevel: the
-- session's; throw.level otherwise). From 0.13 it changes nothing in a person's throw:
-- every person plans and throws on one meter (throw.meterFor, plan.meters). It is kept
-- so older callers and records still read and write it.
throw.level = plan.tune.defaultLevel
function throw.levelFor(s)
	return s.level or s.defaultLevel or throw.level
end
-- The meter a person's throw is planned on (plan.meter), whatever throw.levelFor(s) says:
-- the thrower's own throw level (s.throwLevel, 1.3.0: a player entry's `throw`, easy,
-- standard or hard), else the standard meter. (2.1.0's match meter, the Kid meter, went
-- with Kid mode in 2.1.1.)
function throw.meterFor(s)
	return plan.meter(s.throwLevel)
end

-- ---------- pieces ----------

-- How high a piece's centre sits when it rests on the ground with this
-- orientation (scenes/throw.lua restZ, with the physics' own half extents).
local function restZ(kind, qw, qx, qy, qz)
	local k = body.kinds[kind]
	local _, _, _, _, _, _, r31, r32, r33 = quat.toMatrix(qw, qx, qy, qz)
	if k.shape == 1 then
		if body.tune.rounded > 0 and k.sideRadius then return tw.piece.extent(k,r31,r32,r33) end
		return abs(r31) * k.hx + abs(r32) * k.hy + abs(r33) * k.hz
	end
	return k.hl * abs(r33) + k.r
end

-- surface: the world's (a name), for a standing kubb's seat (world.seat, 1.0): the pose
-- a client draws is the one the throw's world will build, so nothing jumps when it does.
-- pitch (1.8.0; flat since 1.11.0): whether the throw's world is on the pitch (world.new's
-- w.pitch), where a kubb or the king set down stands plumb, with no seat lean.
local function newItem(p, surface, pitch)
	local qw, qx, qy, qz = p.qw, p.qx, p.qy, p.qz
	if not qw then
		local yaw = (p.yaw or 0) / 2
		qw, qx, qy, qz = math.cos(yaw), 0, 0, math.sin(yaw)
	end
	local seated = false
	if surface then
		qw, qx, qy, qz, seated = phys.seat(surface, p.kind, p.x or 0, p.y or 0, qw, qx, qy, qz, pitch, p.seatAnchor)
	end
	local z
	if p.z and not seated then
		z = p.z
	else
		z = restZ(p.kind, qw, qx, qy, qz)
	end
	return {
		id = p.id, kind = p.kind, x = p.x, y = p.y, z = z,
		qw = qw, qx = qx, qy = qy, qz = qz,
		toppled = p.toppled or false, base = p.base, role = p.role, half = p.half,
		debris = p.debris, exact = p.z ~= nil, seatAnchor = p.seatAnchor,
	}
end

-- The practice layout: five base kubbs on each baseline and the king.
function throw.defaultLayout()
	local l = {}
	for _, side in ipairs { { "a", 0 }, { "b", 8 } } do
		for i, x in ipairs(pitch.baseX) do
			l[#l + 1] = { id = side[1] .. i, kind = "kubb", x = x, y = side[2], base = side[2] == 8 }
		end
	end
	l[#l + 1] = { id = "king", kind = "king", x = pitch.king.x, y = pitch.king.y }
	return l
end

-- (1.8.0; flat since 1.11.0) The pieces set on the pitch the throw now has (a practice's
-- surface changed, so its pitch did): a kubb or the king standing stands again plumb at its
-- spot and turn; anything else keeps its pose and rests on the plane.
function throw.resettle(s)
	local pitch = throw.onPitch(s)
	for i, it in ipairs(s.items) do
		local qw, qx, qy, qz = it.qw, it.qx, it.qy, it.qz
		if not it.toppled and (it.kind == "kubb" or it.kind == "king") then
			-- its turn about the vertical, from the pose it stood in
			local yaw = math.atan(2 * (qw * qz + qx * qy), 1 - 2 * (qy * qy + qz * qz))
			local p = { id = it.id, kind = it.kind, x = it.x, y = it.y, yaw = yaw }
			local n = newItem(p, s.surface, pitch)
			for _, k in ipairs { "base", "role", "half", "debris" } do n[k] = it[k] end
			s.items[i] = n
		else
			local b = body.new(it.kind, it.id)
			body.setPose(b, it.x or 0, it.y or 0, 0, qw, qx, qy, qz)
			it.z = -body.lowestZ(b)
		end
	end
end

function throw.standUp(s)
	local items = {}
	for i, p in ipairs(s.layout) do items[i] = newItem(p, s.surface, throw.onPitch(s)) end
	s.items = items
	s.practiceBaton = 0
end

local function itemsFrom(pieces, debris, surface, pitch)
	local items = {}
	for i, p in ipairs(pieces) do items[i] = newItem(p, surface, pitch) end
	for _, p in ipairs(debris or {}) do items[#items + 1] = newItem(p, nil, pitch) end
	return items
end

-- (1.8.0; 1.11.0) Whether the throw's world is on the pitch (world.new's w.pitch: the tune
-- has one and the throw's ground is not false), where the pieces stand plumb.
function throw.onPitch(s)
	return throw.onPitchOf(s.ground)
end
-- G: a pitch, nil (the surface's default, as world.new takes it) or false (the plane)
function throw.onPitchOf(G)
	return phys.tune.ground > 0 and G ~= false
end

function throw.setPieces(s, pieces, debris)
	s.items = itemsFrom(pieces, debris, s.surface, throw.onPitch(s))
end

local function itemById(s, id)
	if not id then return nil end
	for _, it in ipairs(s.items) do
		if it.id == id then return it end
	end
	return nil
end

-- Live targets for the aim camera and the circle (scenes/throw.lua updateTargets).
local function updateTargets(s)
	local tg, sn = {}, {}
	local ids = s.targetIds
	for _, it in ipairs(s.items) do
		if ids then
			if not it.toppled then
				for j = 1, #ids do
					if ids[j] == it.id then
						tg[#tg + 1] = it
						sn[#sn + 1] = it
						break
					end
				end
			end
		elseif not it.toppled and not it.drilled and it.kind ~= "baton" then
			local king = it.kind == "king"
			local far = it.y > s.lineY + 4
			if far and not king then tg[#tg + 1] = it end
			if far or king then sn[#sn + 1] = it end
		end
	end
	s.targets, s.snaps = tg, sn
end

local function kindOf(it)
	if it.kind == "king" then return "king" end
	if it.role == "field" then return "field" end
	return "base"
end

-- ---------- the aim ----------

local function arcShown(s)
	return throw.tune.arc and (s.drill or s.projectile ~= "kubb")
end

-- prepare solves the initial offer. A watched computer can choose a
-- different lane, stance and ARC. Draw that plan before its hand errors.
local function watchedPlan(s)
	return s.watching and s.cpuTarget and s.cpuPlan and tw.autothrow.tune.sharedHand == 1
end

function throw.aimPlan(s)
	return watchedPlan(s) and s.cpuPlan or s.sol
end

-- The carry of a baton's solved launch: how far its centre goes from the hand until it is
-- down at the plan's aim height (flight.carry, with the baton's drag). The last one is
-- kept (the aim draws the same plan many frames running).
local carryKey, carryR = {}, nil
local function launchCarry(sol)
	if not (sol.speed and sol.loft and sol.handZ) then return nil end
	local k = carryKey
	local z = sol.aimZ or 0
	if k[1] ~= sol.speed or k[2] ~= sol.loft or k[3] ~= sol.handZ or k[4] ~= z or k[5] ~= sol.law then
		k[1], k[2], k[3], k[4], k[5] = sol.speed, sol.loft, sol.handZ, z, sol.law
		carryR = flight.carry(sol.speed, rad(sol.loft), sol.handZ - z, flight.tune.dragK.baton, sol.law)
	end
	return carryR
end

-- The original arc's launch (scenes/throw.lua arcLaunch): the flight has the air's
-- drag (flight.carry), so the arc is drawn as the plain parabola from the
-- hand to the same landing in the same time (within 2 to 4 cm of it). A
-- drilled kubb's lands where drill.solveAt puts it: sol.land out, its centre
-- at drill.tune.landZ. A baton's plan already sends its centre through the
-- target (plan.solve: its launch's carry out, at sol.aimZ, in sol.flightT); on a piece
-- (replan's s.aimFace) the arc stops where it reaches the piece's near face,
-- a hair above the aim height: the fourth value is the time drawn to.
local function arcLaunch(s)
	local sol = throw.aimPlan(s)
	local speed, loft, sw = sol.speed or 0, sol.loft or 32, sol.swivel or 0
	local T, R, z1 = sol.T, sol.land, drill.tune.landZ
	local Tdraw = nil
	if s.projectile ~= "kubb" and sol.flightT and sol.dist then
		T, R, z1 = sol.flightT, sol.dist > 0.1 and sol.dist or 0.1, sol.aimZ or 0
		-- (1.7.0) the arc ends where the solved launch carries the centre down to aimZ
		-- (flight.carry of its speed and loft from the hand), not at the distance: with the
		-- square arrival plan.solve solves the line again shorter (the leading end at the
		-- face), and the arc drawn to sol.dist ended about 0.185 m past where the throw goes
		local c = launchCarry(sol)
		if c then R = c + (sol.handFwd or 0) end
		local face = s.aimFace
		if face and face > 0 and face < R then Tdraw = T * face / R end
	elseif not (s.drill and T and R) then
		local lx, ly
		lx, ly, T = flight.predict(s.playerX, s.playerY, sw, loft, speed, nil, nil, nil, s.law)
		lx, ly = lx - s.playerX, ly - s.playerY
		R, z1 = sqrt(lx * lx + ly * ly), 0
	end
	if T <= 0 then return 0, 0, 0, 0 end
	-- a baton's hand (plan.solve's handZ, handFwd): on a short throw lower and
	-- ahead of the feet, so the arc starts there and carries the rest
	local h, g = flight.tune.handHeight, s.law and s.law.g or flight.tune.g
	if s.projectile ~= "kubb" and sol.handZ then
		h = sol.handZ
		if sol.flightT and sol.dist then
			R = R - (sol.handFwd or 0)
			if Tdraw then
				local f = s.aimFace - (sol.handFwd or 0)
				Tdraw = f > 0 and T * f / R or nil
			end
		end
	end
	local vh = R / T
	return vh * math.sin(sw), vh * math.cos(sw), (z1 - h + 0.5 * g * T * T) / T, Tdraw or T
end

-- Where the planned arc starts: the hand (x, y, z), ahead of the stance and
-- lower on a short baton (plan.solve's handZ, handFwd).
local function arcOrigin(s)
	local sol = throw.aimPlan(s)
	local h, f = flight.tune.handHeight, 0
	if s.projectile ~= "kubb" and sol and sol.handZ then h, f = sol.handZ, sol.handFwd or 0 end
	local sw = sol and sol.swivel or 0
	return s.playerX + f * math.sin(sw), s.playerY + f * math.cos(sw), h
end

-- A parabola through the right endpoints can miss a high arc by several
-- centimetres. Sample the clean launch in the plane of the throw. Only the
-- range and height are cached, so moving or turning the stance is harmless.
-- Wind and errors in the stroke still belong to the throw, never the guide.
local path = { r = {}, z = {} }
local function carryArc(s)
	local p = throw.aimPlan(s)
	if not throw.tune.carryArc or s.projectile == "kubb" or s.aimFace
		or not (p.flightT and p.flightT > 0 and p.handZ and p.speed and p.loft) then return end
	local n, k = throw.tune.arcPoints, flight.tune.dragK.baton
	local g = s.law and s.law.g or phys.tune.g
	local drag = s.law and s.law.drag or 1
	if path.speed ~= p.speed or path.loft ~= p.loft or path.h ~= p.handZ or path.T ~= p.flightT
		or path.n ~= n or path.g ~= g or path.k ~= k * drag or path.dt ~= phys.tune.dt then
		phys.batonArc(p.speed, p.loft, p.handZ, s.law, p.flightT, n, path.r, path.z)
		path.speed, path.loft, path.h, path.T = p.speed, p.loft, p.handZ, p.flightT
		path.n, path.g, path.k, path.dt = n, g, k * drag, phys.tune.dt
	end
	return path
end

-- The camera and the client must see the same points, including the
-- hand offset. Keep the parallel arrays for the camera's fit.
local function sampleArc(s, xs, ys, zs)
	local t = throw.tune
	local x0, y0, h = arcOrigin(s)
	local curve = carryArc(s)
	local n = 0
	if curve then
		local sw = throw.aimPlan(s).swivel
		local dx, dy = math.sin(sw), math.cos(sw)
		for i = t.arcSkip, t.arcPoints do
			n = n + 1
			xs[n], ys[n], zs[n] = x0 + dx * curve.r[i], y0 + dy * curve.r[i], curve.z[i]
		end
	else
		local vx, vy, vz, T = arcLaunch(s)
		local g = s.law and s.law.g or flight.tune.g
		for i = t.arcSkip, t.arcPoints do
			local tt = T * i / t.arcPoints
			n = n + 1
			xs[n], ys[n], zs[n] = x0 + vx * tt, y0 + vy * tt, h + vz * tt - 0.5 * g * tt * tt
		end
	end
	return n
end

function throw.arcPoints(s)
	local xs, ys, zs, out = {}, {}, {}, {}
	local n = sampleArc(s, xs, ys, zs)
	for i = 1, n do out[i] = { xs[i], ys[i], zs[i] } end
	return out
end

local function shoulderFit(s, c)
	local t = throw.tune
	local xs, ys, zs, n, across = {}, {}, {}, 0, 0
	if arcShown(s) and not s.watching then
		across = t.arcFitFrom - t.arcSkip
		n = sampleArc(s, xs, ys, zs)
	end
	local R = t.markerRadius
	for k = 0, 3 do
		n = n + 1
		local a = k * math.pi / 2
		xs[n], ys[n], zs[n] = s.markerX + R * math.cos(a), s.markerY + R * math.sin(a), 0
	end
	camera.shoulder(c, s.playerX, s.playerY, s.swivel, s.lineY, n, xs, ys, zs, across)
end

-- The aim camera (scenes/throw.lua aimCamera): first person, blended toward
-- the plan view by s.camMix; k eases the plan view's lens (1 snaps).
local function aimCamera(s, k)
	local mix = s.camMix
	local fp = (mix > 0) and s.fpCam or s.aimCam
	local look
	if not s.watching or s.cpuTarget then
		look = camera.lookDistAt(s.playerX, s.playerY, s.markerX, s.markerY)
	elseif s.targetIds then
		look = camera.lookDistFor(s.playerX, s.playerY, s.targets, #s.targets)
	end
	local back = s.lineY - s.playerY
	if back < 0 then back = 0 end
	camera.aim(fp, s.playerX, s.playerY, s.swivel, s.targets, back, look)
	do
		local dx, dy = s.markerX - s.playerX, s.markerY - s.playerY
		local d = sqrt(dx * dx + dy * dy)
		local r = throw.tune.markerRadius
		if d > r then
			camera.fitNear(fp, s.markerX - dx * r / d, s.markerY - dy * r / d)
		else
			camera.fitNear(fp, s.playerX, s.playerY)
		end
	end
	if mix <= 0 then
		s.shF = nil
		return
	end
	local sh = s.shCam
	shoulderFit(s, sh)
	k = k or 1
	if s.shF and k < 1 then
		local f, cx, cy = sh.f, sh.cx, sh.cy
		if abs(f - s.shF) > 0.5 or abs(cx - s.shCx) > 0.5 or abs(cy - s.shCy) > 0.5 then
			sh.f = s.shF * (f / s.shF) ^ k
			sh.cx = s.shCx + (cx - s.shCx) * k
			sh.cy = s.shCy + (cy - s.shCy) * k
		end
	end
	s.shF, s.shCx, s.shCy = sh.f, sh.cx, sh.cy
	camera.blend(s.aimCam, fp, sh, camera.smooth(mix))
end
throw.aimCamera = aimCamera

-- (a kubb's is its setup's forwardY too, since 0.15.0: the baseline, where it is lineY)
local function forwardLimit(s)
	return s.forwardY
end
throw.forwardLimit = forwardLimit

-- The planner and the action checker must use the same height, even when
-- the receiving player's own marker is elsewhere. A throw to go has no
-- eligible target and aims for the ground. Drills have their own solver.
function throw.aimHeight(s, x, y, selected)
	local sn = s.snaps
	if s.projectile == "kubb" or not sn or #sn == 0 then return 0 end
	if throw.tune.fixedAimHeight then
		-- Use the shot's reference height at the exact marker. The King
		-- is the sole target of a King shot. On a mixed practice pitch
		-- the player can explicitly select him by tapping. No nearby
		-- piece can change the height or truncate the displayed carry.
		for _, it in ipairs(sn) do
			if it.kind == "king" and (#sn == 1 or it.id == selected) then
				return plan.aimZFor("king")
			end
		end
		return plan.aimZFor("kubb")
	end
	-- The control switches to ground outside the snap circle and clips
	-- the drawn arc to the near face of a piece inside it.
	local on = plan.snap(x, y, sn, #sn, throw.tune.snapRadius)
	if on then return plan.aimZFor(on.kind == "king" and "king" or "kubb"), on end
	return 0
end

-- ---------- the king out of the line ----------
-- (2026-12-02) A baton thrown at a field kubb is never lined up through the king when
-- another line exists: the stance may move along the line. The king's reach is how near
-- the line from the stance to the target may pass the king's centre: its half width, a
-- baton's half length (a tilted or turning baton sweeps that far either side of its line)
-- and a margin. Only for a person's throw in a match (s.kingGuard, set by the session), at
-- a standing field kubb: the computer chooses its own aim, and a base kubb's high arc
-- passes over the king.

function throw.kingReach()
	local k = body.kinds
	return k.king.hx + k.baton.length / 2 + throw.tune.kingMargin
end

local function kingOf(s)
	for _, it in ipairs(s.items) do
		if it.kind == "king" and not it.toppled then return it end
	end
	return nil
end

-- How near the segment from (px, py) to (tx, ty) passes (kx, ky).
local function gapTo(px, py, tx, ty, kx, ky)
	local dx, dy = tx - px, ty - py
	local L2 = dx * dx + dy * dy
	local f = L2 > 0 and ((kx - px) * dx + (ky - py) * dy) / L2 or 0
	if f < 0 then f = 0 elseif f > 1 then f = 1 end
	local cx, cy = px + f * dx - kx, py + f * dy - ky
	return sqrt(cx * cx + cy * cy)
end

-- The standing field kubb a baton's circle at (tx, ty) is on, when the king is guarded
-- for this throw; else nil.
local function guardedOn(s, tx, ty)
	if not (s.kingGuard and throw.tune.kingAware) or s.projectile == "kubb" or not s.snaps then return nil end
	local on = plan.snap(tx, ty, s.snaps, #s.snaps, throw.tune.snapRadius)
	if on and on.role == "field" and on.kind ~= "king" then return on end
	return nil
end

-- The stance x on the line at y nearest plan.stance's that keeps the king out of the line
-- to (tx, ty), or nil when none along the line does. Scanned outward 1 cm at a time,
-- toward the target's side of the king first.
local function clearX(s, tx, ty, y, king)
	local hw = throw.tune.halfWidth
	local x0 = max(-hw, min(hw, tx))
	local R = throw.kingReach()
	if gapTo(x0, y, tx, ty, king.x, king.y) >= R then return x0 end
	local dir = (tx >= king.x) and 1 or -1
	for i = 1, floor(200 * hw) do
		local d = i * 0.01
		for _, x in ipairs { x0 + dir * d, x0 - dir * d } do
			if x >= -hw and x <= hw and gapTo(x, y, tx, ty, king.x, king.y) >= R then return x end
		end
	end
	return nil
end

-- Distance from the release capsule to an upright own kubb, in the kubb's
-- local axes. As in collide.capsuleBox, shrink the box by its edge rounding
-- and add it to the radius. The squared distance along the segment is
-- convex. Bisect its slope to within 4 microns, stopping at any overlap.
-- No world, contact buffer or forward simulation while dragging the aim.
local function overlaps(it, x, y, z, qw, qx, qy, qz)
	if body.tune.rounded > 0 then
		-- Use the real rim as well as the shaft. This runs only for an own
		-- piece within arm's reach, outside the simulation. Keep the active
		-- prefix of the shared scratch buffer intact.
		local a, b = body.new("baton"), body.new("kubb")
		body.setPose(a,x,y,z,qw,qx,qy,qz)
		body.setPose(b,it.x,it.y,it.z,it.qw,it.qx,it.qy,it.qz)
		local C = tw.collide.C
		local n = C.n
		tw.collide.capsuleBox(a,b,0)
		local hit = C.n > n
		C.n = n
		return hit
	end
	local ax, ay, az = quat.rotate(qw,qx,qy,qz,0,0,1)
	local w, i, j, k = it.qw, -it.qx, -it.qy, -it.qz
	x, y, z = quat.rotate(w, i, j, k, x - it.x, y - it.y, z - it.z)
	ax, ay, az = quat.rotate(w, i, j, k, ax, ay, az)
	local box, baton, br = body.kinds.kubb, body.kinds.baton, tw.collide.tune.batonRound
	local hx, hy, hz = box.hx - br, box.hy - br, box.hz - br
	local r = baton.r + br
	local lo, hi = -baton.hl, baton.hl
	for _ = 1, 17 do
		local t = (lo + hi) * 0.5
		local u, v, a = x + ax * t, y + ay * t, z + az * t
		local dx, dy, dz = u - max(-hx, min(hx, u)), v - max(-hy, min(hy, v)), a - max(-hz, min(hz, a))
		if dx * dx + dy * dy + dz * dz < r * r then return true end
		if dx * ax + dy * ay + dz * az < 0 then lo = t else hi = t end
	end
	return false
end

-- Project an upright or leaning line Kubb onto a world axis. Its
-- diagonal can be wider than its face even with rounded edges.
local function lineExtent(it, x, y, z)
	return tw.piece.extent(body.kinds.kubb, quat.rotate(it.qw, -it.qx, -it.qy, -it.qz, x, y, z))
end

-- The nominal, untilted hand before the swing. This is a choice of feet,
-- independent of the later release errors, arc and tilt (also in check.lua).
local function obstructed(s, x, y, tx, ty)
	local dx, dy = tx - x, ty - y
	local d = sqrt(dx * dx + dy * dy)
	local baton = body.kinds.baton
	-- Allow 5 mm of clearance beside either centre stake.
	local gap = pitch.stakeRadius + baton.r + 0.005
	for i = 3, 4 do
		local stake = pitch.stakes[i]
		if gapTo(x, y, tx, ty, stake.x, stake.y) < gap then return true end
	end
	if d >= flight.tune.nearM and plan.tune.flatHand ~= 1 then return false end
	local reach = flight.tune.nearReach + baton.length / 2 + body.kinds.kubb.hx * 2
	for _, it in ipairs(s.items) do
		if it.kind == "kubb" and it.role == "field" and it.half == s.side and not it.toppled
			and abs(it.x - x) < reach and abs(it.y - y) < reach then
			local h, fwd, flat, _, tip, grip = plan.handAt(d,s.law,plan.armFor(throw.meterFor(s)),y)
			local px, py, pz, w, i, j, k = phys.batonLaunchState(x, y, math.atan(dx, dy), 0, 0, 0, 0, h, fwd, tip)
			if overlaps(it, px, py, pz, w, i, j, k) then return true end
			-- As the tail passes the line, leave room for a legal
			-- tilt in either direction and any starting ARC. The
			-- grip turns from level through at most a quarter turn
			-- times the share of arm motion. Keep the feet fixed
			-- when the player subsequently changes ARC or TILT.
			if grip and body.tune.rounded > 0 and d > 0 then
				local ux, uy = dx/d, dy/d
				local along = (it.x-x)*ux + (it.y-y)*uy
				local across = abs((it.x-x)*uy - (it.y-y)*ux)
				local exit = along + lineExtent(it,ux,uy,0) + baton.length/2 - fwd
				local axial = (baton.length/2-baton.rim)*math.sin(grip*math.pi/2)
				local width = baton.r + axial*math.sin(rad(plan.tune.legalTiltDeg))
				if exit > 0 and across < lineExtent(it,uy,-ux,0) + width then
					local depth = axial + baton.r
					local drop = h - (it.z + lineExtent(it,0,0,1) + depth + phys.tune.margin)
					if drop <= 0 then return true end
					local loft = rad(plan.loftFor(plan.arcFor("baton",d,s.law)) * flat)
					local ft = flight.tune
					local pace = plan.drivePace(d,s.law)
					if flight.carry(pace, loft, drop, ft.dragK.baton, s.law) <= exit then return true end
				end
			end
		end
	end
	return false
end

-- Keep king avoidance first. Prefer the inward half-metre step. In
-- the development hand, check the other direction before leaving the
-- player in an obstructed stance. Never move a clear line into danger.
function throw.autoStance(s, tx, ty)
	local o = plan.stance(tx, ty, s.lineY, forwardLimit(s), throw.tune.halfWidth, {})
	if not guardedOn(s, tx, ty) then return o.x, o.y end
	local king = kingOf(s)
	local x = king and clearX(s, tx, ty, o.y, king) or o.x
	if o.y > s.lineY and o.y < pitch.king.y and obstructed(s, x, o.y, tx, ty) then
		local delta = x >= 0 and -0.50 or 0.50
		local reach = throw.kingReach()
		local best = king and gapTo(x, o.y, tx, ty, king.x, king.y) or reach
		local choice = x
		local attempts = plan.tune.flatHand == 1 and 2 or 1
		for _ = 1, attempts do
			local step = x + delta
			delta = -delta
			if abs(step) <= throw.tune.halfWidth and not obstructed(s, step, o.y, tx, ty) then
				local gap = king and gapTo(step, o.y, tx, ty, king.x, king.y) or reach
				if gap >= reach then return step, o.y end
				-- Some targets are themselves inside the warning radius.
				-- Only improve clearance there. The warning stays on.
				if attempts == 2 and best < reach and gap > best then choice, best = step, gap end
			end
		end
		return choice, o.y
	end
	return x, o.y
end

-- The line from the stance to the circle passes within the king's reach, for a guarded
-- throw at a field kubb (docs/SESSION.md: need.setup.kingInLine, aim.kingInLine).
function throw.kingInLine(s)
	if not guardedOn(s, s.markerX, s.markerY) then return false end
	local king = kingOf(s)
	if not king then return false end
	return gapTo(s.playerX, s.playerY, s.markerX, s.markerY, king.x, king.y) < throw.kingReach()
end

-- Can a baton at this target keep the king out of its line: from the stance as walked when
-- it is set, else from some spot on the line (clearX)?
local function clearFor(s, it, king)
	if it.role ~= "field" then return true end
	if s.stanceSet then
		return gapTo(s.playerX, s.playerY, it.x, it.y, king.x, king.y) >= throw.kingReach()
	end
	return clearX(s, it.x, it.y, forwardLimit(s), king) ~= nil
end

-- The side a person's kubbs are thrown in to by default (+1 right, -1 left, view frame):
-- the side the field kubbs already standing in that half are on, so the group grows;
-- else the side farther from the scene's obstacles (Mars's rocks); else the right.
local function inkastSide(s, off, y)
	local sum, n = 0, 0
	for _, it in ipairs(s.items) do
		if it.role == "field" and not it.toppled and it.half ~= s.side then sum, n = sum + it.x, n + 1 end
	end
	if n > 0 and abs(sum / n) >= 0.05 then return sum > 0 and 1 or -1 end
	local obs = s.ground and s.ground.obstacles
	if obs and #obs > 0 then
		local function room(x)
			local best = math.huge
			for _, o in ipairs(obs) do
				local ox, oy = tw.frame.point(s.side, o.x, o.y)
				local dx, dy = ox - x, oy - y
				best = min(best, sqrt(dx * dx + dy * dy) - max(o.hx, o.hy))
			end
			return best
		end
		if room(-off) > room(off) then return -1 end
	end
	return 1
end

-- The default release for the throw as it is planned now: a drill's, or a baton's
-- for the distance from the stance to the circle (plan.arcFor; from 0.16 the lowered
-- line, the drive close in).
function throw.defaultArc(s)
	if s.projectile == "kubb" then return plan.arcFor("drill") end
	local dx, dy = s.markerX - s.playerX, s.markerY - s.playerY
	return plan.arcFor("baton", math.sqrt(dx * dx + dy * dy), s.law)
end

function throw.timedBackLimit()
	if throw.tune.timedLimit then return plan.timedBackLimit() end
end

local function replan(s)
	local kubb = s.projectile == "kubb"
	if not s.stanceSet then
		s.playerX, s.playerY = throw.autoStance(s, s.markerX, s.markerY)
	end
	if not s.arcSet then s.release = throw.defaultArc(s) end
	local q = {
		projectile = kubb and "kubb" or "baton",
		px = s.playerX, py = s.playerY, tx = s.markerX, ty = s.markerY,
		release = s.release, meter = throw.meterFor(s),
		-- a drill runs on by the ground and less with spin (drill.slideFor)
		surface = s.surface, law = s.law, spin = kubb and s.spin or 0,
	}
	local on
	q.aimZ, on = throw.aimHeight(s, s.markerX, s.markerY, s.markerOnId)
	if on then
		local king = on.kind == "king"
		local dx, dy = s.markerX - s.playerX, s.markerY - s.playerY
		local d = sqrt(dx * dx + dy * dy)
		local along = d > 0 and ((on.x - s.playerX) * dx + (on.y - s.playerY) * dy) / d or 0
		s.aimFace = along - (king and body.kinds.king.hx or body.kinds.kubb.hx)
	else
		s.aimFace = nil
	end
	local sol = plan.solve(q, {})
	-- A stance or aim change can lift the floor above the player's kept
	-- ARC. Use the reachable line now and keep the choice for the return.
	local raised
	s.arcMin, raised = plan.arcFloor(q, throw.timedBackLimit())
	if raised and sol.release < s.arcMin then
		q.release = s.arcMin
		plan.solve(q, sol)
	end
	s.sol = sol
	s.swivel, s.loftDeg = sol.swivel, sol.loft
	s.planLevel, s.planMeter, s.planDirty = throw.levelFor(s), q.meter, false
end

-- Is the plan stale: marked so, or made for another level or meter (1.3.0: a thrower
-- with another throw level)?
local function stale(s)
	return s.planDirty or s.planLevel ~= throw.levelFor(s) or s.planMeter ~= throw.meterFor(s)
end
throw.replan = replan

local function settleMarker(s, snap)
	local sn = s.snaps
	local best, bd = nil, math.huge
	for i = 1, #sn do
		local dx, dy = sn[i].x - s.markerX, sn[i].y - s.markerY
		local d = dx * dx + dy * dy
		if d < bd then best, bd = sn[i], d end
	end
	if best then s.markerKind = kindOf(best) end
	s.markerOnId = nil
	if snap then
		local it = plan.snap(s.markerX, s.markerY, sn, #sn, throw.tune.snapRadius)
		if it then s.markerX, s.markerY, s.markerOnId = it.x, it.y, it.id end
	end
	s.planDirty = true
end

local function retarget(s, keep)
	if keep and s.markerSet then
		local sn, r = s.snaps, throw.tune.keepNear
		for i = 1, #sn do
			local dx, dy = sn[i].x - s.markerX, sn[i].y - s.markerY
			if dx * dx + dy * dy <= r * r then
				settleMarker(s, false)
				return
			end
		end
	end
	s.markerSet = false
	local on = itemById(s, s.markerOnId)
	if keep and on and not on.toppled then
		for i = 1, #s.snaps do
			if s.snaps[i] == on then
				s.markerX, s.markerY, s.markerKind = on.x, on.y, kindOf(on)
				s.planDirty = true
				return
			end
		end
	end
	-- the nearest target; for a guarded throw (the king out of the line) the nearest whose
	-- line can keep the king out of it, and the nearest of all only when none can
	local tg = s.targets
	local king = (s.kingGuard and throw.tune.kingAware and s.projectile ~= "kubb") and kingOf(s) or nil
	local best, bd, clear, cd = nil, math.huge, nil, math.huge
	for i = 1, #tg do
		local dx, dy = tg[i].x - s.playerX, tg[i].y - s.playerY
		local d = dx * dx + dy * dy
		if d < bd then best, bd = tg[i], d end
		if king and d < cd and clearFor(s, tg[i], king) then clear, cd = tg[i], d end
	end
	if clear then best = clear end
	if best then s.markerX, s.markerY, s.markerOnId, s.markerKind = best.x, best.y, best.id, kindOf(best) end
	s.planDirty = true
end

local function freshPlan(s)
	s.arcSet, s.tilt, s.spin = false, 0, 0
	s.planDirty = true
end

local function clearLast(s)
	s.lastBack, s.lastStop, s.showVerdicts, s.restText = nil, nil, false, nil
end
throw.clearLast = clearLast

-- The circle's starting place for kubbs thrown in: markerStartY out on the middle, or for
-- a person's kubbs in a match (aside: the king out of the line) to one side of it, far
-- enough that a baton's line from straight behind a kubb resting there misses the king's
-- reach even when it rests inkastSpread across from the circle (0.495 m).
local function markerHome(s, aside)
	local y = s.lineY + drill.tune.markerStartY
	local x = 0
	if aside and throw.tune.kingAware then
		local off = throw.kingReach() + throw.tune.inkastSpread
		x = inkastSide(s, off, y) * off
	end
	s.markerX, s.markerY, s.markerOnId = x, y, nil
	s.planDirty = true
end

local function resetSwing(s)
	s.arm, s.armed, s.pointerDown, s.touch = nil, false, false, nil
	swing.reset(s.swing)
end

-- A fast sample can traverse both edges of a band. Report them in travel
-- order, including the last real movement before release or a let-down.
local function edge(s, name, direction)
	s.crossings = s.crossings or {}
	s.crossings[#s.crossings + 1] = { band = name, edge = direction }
end

local function bandEdges(s, a, b, lo, hi, name)
	if a < b then
		if a < lo and b >= lo then edge(s, name, "enter") end
		if a <= hi and b > hi then edge(s, name, "exit") end
	elseif a > b then
		if a > hi and b <= hi then edge(s, name, "enter") end
		if a >= lo and b < lo then edge(s, name, "exit") end
	end
end

function throw.new(opts)
	opts = opts or {}
	local scene = opts.scene or (opts.ground and opts.ground.scene)
	local s = {
		mode = "aim",            -- "aim" | "cputhink" | "cpuswing"
		playerX = 0, playerY = throw.tune.lineY,
		swivel = 0, loftDeg = flight.tune.loftDefaultDeg,
		arm = nil, armed = false, pointerDown = false,
		swing = swing.new(),
		aimCam = camera.new(), fpCam = camera.new(), shCam = camera.new(),
		camMix = 0, shF = nil, shCx = nil, shCy = nil, planHeld = false,
		throws = 0,
		surface = opts.surface or throw.tune.surface,
		scene = scene, law = tw.scenes.get(scene).law,
		ground = opts.ground,   -- (1.8.0) the match's pitch (core/ground), or nil
		side = nil,             -- the side throwing: the frame the world is built in
		set = opts.set or throw.tune.set,
		defaultLevel = opts.level,
		throwLevel = opts.throwLevel, -- the person's throw level (1.3.0): "easy" or "hard", nil standard
		layout = throw.defaultLayout(),
		items = {}, targets = {}, snaps = {},
		lineY = throw.tune.lineY, forwardY = throw.tune.lineY, advY = nil,
		projectile = "baton", projectileId = nil,
		auto = true,
		drill = false, thisDrill = false, drillSeq = 0,
		markerX = 0, markerY = 0, markerHeld = 0, markerSide = nil, markerFixed = false,
		markerOnId = nil, markerSet = false, markerKind = "base", markerMoving = false,
		stanceSet = false,
		release = plan.arcFor("baton"), arcSet = false, tilt = 0, spin = 0,
		sol = {}, planDirty = true, planLevel = nil,
		lastBack = nil, lastStop = nil, showVerdicts = false,
		vPower = 0, vRelease = 0, vSteady = true, restText = nil,
		watching = false,
		railName = "PRACTICE",
	}
	s.swing.onArm = function(a, b)
		local p = s.sol
		if b > a then
			bandEdges(s, a, b, -p.powerHi, -p.powerLo, "power")
			bandEdges(s, a, b, p.releaseLo, p.releaseHi, "release")
		elseif b < a then
			bandEdges(s, a, b, p.releaseLo, p.releaseHi, "release")
			bandEdges(s, a, b, -p.powerHi, -p.powerLo, "power")
		end
	end
	throw.standUp(s)
	updateTargets(s)
	retarget(s, false)
	replan(s)
	aimCamera(s)
	return s
end

-- A reminder of a previous miss, never a prediction or a change to the shot.
-- Project the fallen box onto the across-lane and vertical axes at its new
-- pose. Check the drawn arc there, including the reach of a turning baton.
function throw.laneBlocker(s)
	if not s.lastBlocker or s.watching or s.projectile ~= "baton" then return end
	local p = itemById(s, s.lastBlocker)
	if not p or not p.debris or not p.toppled or p.kind ~= "kubb" then return end
	local x, y, h = arcOrigin(s)
	local dx, dy = s.markerX - x, s.markerY - y
	local length = sqrt(dx * dx + dy * dy)
	if length < 0.001 then return end
	dx, dy = dx / length, dy / length
	local u, v = p.x - x, p.y - y
	local along = u * dx + v * dy
	if along <= 0 or along >= length then return end
	local box, baton = body.kinds.kubb, body.kinds.baton
	local function extent(nx, ny, nz)
		local a, b, c = quat.rotate(p.qw, -p.qx, -p.qy, -p.qz, nx, ny, nz)
		if body.tune.rounded > 0 then return tw.piece.extent(box, a,b,c) end
		return abs(a) * box.hx + abs(b) * box.hy + abs(c) * box.hz
	end
	if abs(u * dy - v * dx) > extent(dy, -dx, 0) + baton.r then return end
	local curve, z = carryArc(s)
	if curve then
		local i = 1
		while i < curve.n and curve.r[i] < along do i = i + 1 end
		local r0, r1 = curve.r[i-1], curve.r[i]
		local f = r1 > r0 and min(1, (along - r0) / (r1 - r0)) or 1
		z = curve.z[i-1] + f * (curve.z[i] - curve.z[i-1])
	else
		local vx, vy, vz, duration = arcLaunch(s)
		local speed = sqrt(vx * vx + vy * vy)
		if speed <= 0 then return end
		local t = min(along / speed, duration)
		z = h + vz * t - 0.5 * (s.law and s.law.g or flight.tune.g) * t * t
	end
	if z > p.z + extent(0, 0, 1) + baton.length / 2 then return end
	return { id = p.id, x = p.x, y = p.y, z = p.z }
end

-- The match: set the next throw up (scenes/throw.lua throw.prepare).
function throw.prepare(s, setup)
	s.lastBlocker = nil
	if setup.surface then s.surface = setup.surface end
	s.side = setup.side
	throw.setPieces(s, setup.pieces, setup.debris)
	-- A watched raise ends on the same body that is about to enter the next
	-- throw (1.11.0: plumb on the plane, its centre at its half height).
	if setup.settled and s.ground then
		for _, entry in ipairs(setup.settled.list) do
			local it = itemById(s, entry.id)
			if it then
				local qw, qx, qy, qz = tw.frame.quat(setup.side, it.qw, it.qx, it.qy, it.qz)
				entry.seat = { qw = qw, qx = qx, qy = qy, qz = qz }
				entry.restZ = it.z
			end
		end
	end
	s.lineY, s.forwardY, s.advY = setup.lineY, setup.forwardY or setup.lineY, setup.advY
	s.projectile, s.projectileId = setup.projectile, setup.kubb or setup.batonId
	s.targetIds = setup.targets
	s.markerNear = setup.markerNear -- (1.4.0) the throw to go's nearest circle
	s.auto = false
	updateTargets(s)
	if s.stanceSide ~= setup.side then clearLast(s) end
	-- Stay put (Jamie, 2026-11-14): a team's batons after its first of a
	-- turn keep the stance walked to, held to where this one may stand.
	local keep = setup.projectile == "baton" and (setup.n or 1) > 1
		and s.stanceSide == setup.side and s.stanceKind == "baton"
	local t = throw.tune
	if keep and s.stanceSet then
		s.playerX = max(-t.halfWidth, min(t.halfWidth, s.playerX))
		s.playerY = max(s.lineY - t.backMax, min(s.forwardY, s.playerY))
	else
		s.stanceSet = false
		s.playerX, s.playerY = 0, s.forwardY
	end
	s.stanceSide, s.stanceKind = setup.side, setup.projectile
	freshPlan(s)
	local adv = s.forwardY - s.lineY
	s.advMeters = (setup.projectile == "baton" and adv > 0.05) and adv or nil
	s.advText = s.advMeters and fmt("ADVANTAGE LINE  %.1f M", s.advMeters) or nil
	s.markerFixed = false
	if setup.projectile == "kubb" then
		if not (s.drill and s.markerSide == setup.side) then
			markerHome(s, s.kingGuard)
			s.keptSpin = nil
		end
		s.markerSide = setup.side
		s.drill = true
		-- A kubb's spin is a turn setting (Jamie, 2026-11-20: "Keep between throws"): the
		-- spin a person threw the side's last kubb with (s.keptSpin, set from the action
		-- by Session:applyThrow) stays for the rest of the side's kubbs in this inkast
		-- turn, rethrows included, with the same scope as the circle. Arc and tilt are
		-- throw settings: freshPlan above put them back.
		s.spin = s.keptSpin or 0
	else
		s.drill = false
		s.keptSpin = nil
		retarget(s, keep)
	end
	s.thisDrill = false
	s.mode = "aim"
	s.flagText = nil
	s.cpuThrow, s.cpuPlan, s.cpuTarget, s.cpuSpeed, s.cpuAim = nil, nil, false, nil, nil
	s.remote = nil
	resetSwing(s)
	s.camMix, s.planHeld, s.shF = 0, false, nil
	replan(s)
	-- the aim offered could not keep the king out of the line (need.setup.kingInLine)
	s.kingInLineOffered = throw.kingInLine(s) or nil
	aimCamera(s)
end

-- Practice: drill kubbs (on) or throw batons (off).
function throw.setDrill(s, on)
	s.markerFixed = false
	s.drill = on and true or false
	s.projectile = on and "kubb" or "baton"
	s.projectileId = nil
	s.stanceSet = false
	freshPlan(s)
	s.keptSpin = nil
	clearLast(s)
	if on then
		markerHome(s)
	else
		s.playerX, s.playerY = 0, s.lineY
		retarget(s, false)
	end
	resetSwing(s)
	s.flagText = nil
	replan(s)
	aimCamera(s)
	return true
end

-- Practice: everything standing again.
function throw.reset(s)
	throw.standUp(s)
	s.thisDrill = false
	updateTargets(s)
	s.mode = "aim"
	resetSwing(s)
	if not s.drill then retarget(s, false) end
	-- practice with KUBBS on keeps its spin from throw to throw until the pitch is reset
	-- (a kubb's spin is a turn setting, Jamie, 2026-11-20)
	if s.drill then s.spin, s.keptSpin = 0, nil end
	s.planDirty = true
	replan(s)
	aimCamera(s)
end

-- drill.clampMarker, with a set-up's own nearest circle (1.4.0: the throw to go's,
-- setup.markerNear, m from the line; nil: drill's).
local function clampMarker(s, x, my)
	local near = s.markerNear
	local mx, cy = drill.clampMarker(x, my)
	if near and my < cy then cy = max(near, my) end
	return mx, cy
end
throw.clampMarker = clampMarker

-- The circle onto (x, y) (view frame), clamped by drill.clampMarker.
-- snap: onto a standing target within snapRadius (scenes/throw.lua aimAt);
-- without it the circle is where it was put, as the d-pad leaves it
-- (markerSet: kept for the team's next throw while a target stands near).
function throw.setTarget(s, x, y, snap)
	if s.markerFixed then return false end
	local mx, my = clampMarker(s, x, y - s.lineY)
	s.markerX, s.markerY = mx, s.lineY + my
	if snap then
		settleMarker(s, s.projectile ~= "kubb")
	else
		s.markerSet = true
		settleMarker(s, false)
	end
	replan(s)
	aimCamera(s)
	return true
end

-- The stance onto (x, y), held to the line's ends, backMax behind it and
-- the forward limit (as walking is): "A has walked it".
function throw.setStance(s, x, y)
	local t = throw.tune
	s.playerX = max(-t.halfWidth, min(t.halfWidth, x))
	s.playerY = max(s.lineY - t.backMax, min(forwardLimit(s), y))
	s.stanceSet = true
	replan(s)
	aimCamera(s)
end

-- The stance follows the target again (plan.stance).
function throw.freeStance(s)
	s.stanceSet = false
	replan(s)
	aimCamera(s)
end

-- ARC and the drive's floor (0.16): the release a person sets is kept as they set it,
-- but never under the throw's floor at the time they set it (s.arcMin, plan.arcFloor),
-- so what ARC shows is what is kept. When the circle or the stance moves, the floor moves
-- with them: a kept release under the new floor is planned at the floor (and shown at
-- it), and when the floor falls again the plan comes back to the kept release, the value
-- the player last saw. A step goes from the release as it is planned (the effective one,
-- never the kept one under the floor) and never under the floor, so every step, and
-- every reversal at the floor, moves the throw at once (Codex on #47).
local function effectiveRelease(s)
	local f = s.arcMin or plan.tune.releaseMinDeg
	return s.release < f and f or s.release
end
throw.effectiveRelease = effectiveRelease

function throw.setArc(s, releaseDeg)
	local r = plan.clampRelease(releaseDeg, s.projectile)
	local f = s.arcMin or plan.tune.releaseMinDeg
	s.release, s.arcSet = r < f and f or r, true
	replan(s)
	aimCamera(s)
end

-- B + up/down: the release half an hour a step, from the release as planned.
function throw.stepArc(s, step)
	local r = plan.clampRelease(effectiveRelease(s) + step * plan.tune.arcStepDeg, s.projectile)
	local f = s.arcMin or plan.tune.releaseMinDeg
	s.release = r < f and f or r
	s.arcSet, s.planDirty = true, true
	replan(s)
	aimCamera(s)
end

-- B + left/right: a baton's tilt or a kubb's spin, a step.
function throw.stepSide(s, side)
	local pt = plan.tune
	if s.projectile == "kubb" then
		s.spin = max(-pt.spinSteps, min(pt.spinSteps, s.spin + side))
		s.planDirty = true
	else
		s.tilt = max(-pt.tiltMaxDeg, min(pt.tiltMaxDeg, s.tilt + side * pt.tiltStepDeg))
	end
end

-- Any value in range (Jamie, 2026-11-20): a baton's tilt in degrees, a kubb's spin in
-- taps (fractions too). Each does nothing for the other projectile. setArc takes any
-- release already (plan.clampRelease does not round).
local function finite(v) return type(v) == "number" and v == v end

function throw.setTilt(s, deg)
	if s.projectile == "kubb" or not finite(deg) then return false end
	s.tilt = plan.clampTilt(deg)
	return true
end

function throw.setSpin(s, taps)
	if s.projectile ~= "kubb" or not finite(taps) then return false end
	s.spin = plan.clampSpin(taps)
	s.planDirty = true
	replan(s)
	aimCamera(s)
	return true
end

-- What a slider draws for each of the plan's controls: its range, default, value, the
-- tick a held key slides by and the step a press jumps by. arc for every throw; tilt for
-- a baton, spin for a kubb. scope: "throw" (back to default at every throw) or "turn"
-- (kept for the side's next kubb in the inkast turn).
function throw.controls(s)
	local pt = plan.tune
	local kubb = s.projectile == "kubb"
	local out = {
		arc = { min = s.arcMin or pt.releaseMinDeg, max = pt.releaseMaxDeg,
			value = effectiveRelease(s), set = s.arcSet and true or false,
			knee = pt.driveKneeDeg,
			default = throw.defaultArc(s), tick = pt.arcTickDeg, step = pt.arcStepDeg,
			unit = "deg", scope = "throw" },
	}
	if kubb then
		out.spin = { min = -pt.spinSteps, max = pt.spinSteps, value = s.spin, default = 0, tick = pt.spinTick,
			step = 1, unit = "taps", radPerTap = pt.spinPerStep, baseRad = drill.launchSpin(0), scope = "turn" }
		if drill.tune.zeroSpin == 1 then
			-- The first tap includes the wrist spiral. Each further tap
			-- adds radPerTap. Expose the current signed rate directly.
			out.spin.firstRad = drill.launchSpin(pt.spinPerStep)
			out.spin.launchRad = drill.launchSpin(s.spin * pt.spinPerStep)
		end
	else
		out.tilt = { min = -pt.tiltMaxDeg, max = pt.tiltMaxDeg, value = s.tilt, default = 0, tick = pt.tiltTickDeg,
			step = pt.tiltStepDeg, unit = "deg", scope = "throw" }
	end
	return out
end

-- The plan starts afresh (arc follows the target, no tilt or spin).
function throw.freshPlan(s)
	freshPlan(s)
	replan(s)
	aimCamera(s)
end

-- ---------- the dial ----------

local function wrap(d)
	d = d % 360
	if d > 180 then d = d - 360 end
	return d
end

-- scenes/throw.lua swingInput: arming at the bottom of the turn, then core/swing.
local function swingInput(s, sw, delta, arm, prevArm, dt)
	if sw.phase == "idle" then
		if not s.armed then
			if swing.crossedBack(prevArm, arm) then
				s.armed = true
				delta = arm * swing.tune.forwardSign
			else
				delta = 0
			end
		elseif arm >= 0 then
			s.armed = false
			sw.pending = 0
			delta = 0
		end
	end
	local ev = swing.update(sw, delta, dt)
	if ev then s.armed = false end
	if sw.phase == "winding" and (s.lastBack or s.showVerdicts) then clearLast(s) end
	return ev
end

-- One aim frame (scenes/throw.lua aimInput and the aim part of throw.update).
-- inp = { arm = forward degrees in (-180, 180] or nil (the pointer is not
-- on the dial), dt = s, plan = the plan view held, move = {dx, dy} (the
-- circle's keys, -1..1), walk = {dx, dy} (the stance's keys) }.
-- Returns nil, "letdown" or "release" (then s.swing.result).
function throw.aimFrame(s, inp)
	local t = throw.tune
	local dt = inp.dt or 1 / 60
	if dt <= 0 then dt = 1 / 60 end
	local mv, wk = inp.move or {}, inp.walk or {}
	local mdx, mdy = mv.dx or mv[1] or 0, mv.dy or mv[2] or 0
	local wdx, wdy = wk.dx or wk[1] or 0, wk.dy or wk[2] or 0
	local holdPlan = inp.plan and true or false
	s.planHeld = holdPlan
	local moving = false
	if wdx ~= 0 or wdy ~= 0 then
		if wdx ~= 0 then
			s.playerX = max(-t.halfWidth, min(t.halfWidth, s.playerX + wdx * t.walkSpeed * dt))
		end
		if wdy ~= 0 then
			s.playerY = max(s.lineY - t.backMax, min(forwardLimit(s), s.playerY + wdy * t.walkSpeed * dt))
		end
		s.stanceSet, s.planDirty = true, true
	end
	if (mdx ~= 0 or mdy ~= 0) and not s.markerFixed then
		local dtn = drill.tune
		s.markerHeld = s.markerHeld + dt
		local v = min(dtn.markerSpeedMax, dtn.markerSpeed + dtn.markerAccel * s.markerHeld)
		local mx, my = clampMarker(s, s.markerX + mdx * v * dt, s.markerY - s.lineY + mdy * v * dt)
		s.markerX, s.markerY, s.markerOnId, s.markerSet = mx, s.lineY + my, nil, true
		s.planDirty = true
		moving = true
	end
	if not moving then
		s.markerHeld = 0
		if s.markerMoving then settleMarker(s, false) end
	end
	s.markerMoving = moving
	local changed = stale(s)
	if changed then replan(s) end
	-- the plan view: a smooth move both ways (camera.tune.shoulder.time)
	local st = camera.tune.shoulder
	local want = (s.planHeld and not s.watching) and 1 or 0
	local step = (st.time > 0) and dt / st.time or 1
	if s.camMix < want then s.camMix = min(want, s.camMix + step)
	elseif s.camMix > want then s.camMix = max(want, s.camMix - step) end
	aimCamera(s, (st.refit > 0) and min(1, dt / st.refit) or 1)
	if s.watching then return nil, changed end
	-- the dial
	local sw = s.swing
	local arm = inp.arm
	if holdPlan then
		-- while the plan view is held the dial does not throw (B on the Playdate)
		if s.touch or sw.phase ~= "idle" then resetSwing(s) end
		s.armed = false
		s.arm, s.pointerDown = arm, arm ~= nil
		return nil, changed
	end
	if inp.touch or s.touch then
		local ev = tw.web.touch.frame(s, inp.touch or {})
		if sw.phase == "winding" then clearLast(s) end
		return ev, changed, "touch"
	end
	if arm == nil then
		-- the pointer is up
		local was = s.pointerDown
		s.pointerDown = false
		s.arm = nil
		if not was then
			-- nothing held: only the cooldown runs
			if sw.phase == "cooldown" then swing.update(sw, 0, dt) end
			return nil, changed
		end
		if sw.phase == "swinging" then
			-- lifting the pointer while swinging forward is the release: core/swing is
			-- fed stopped frames until its stop test releases (or lets down)
			local d = wtune().dial
			local n = math.ceil(d.upFeedS / d.upFeedDt)
			for _ = 1, n do
				local ev = swing.update(sw, 0, d.upFeedDt)
				if ev then
					s.armed = false
					return ev, changed
				end
			end
			swing.reset(sw)
			s.armed = false
			return "letdown", changed
		end
		-- winding or armed: letting go puts the arm down, no throw
		local winding = sw.phase == "winding" or (sw.phase == "idle" and (s.armed or sw.pending > 0))
		if sw.phase ~= "cooldown" then swing.reset(sw) end
		s.armed = false
		return winding and "letdown" or nil, changed
	end
	local prevArm = s.arm
	if not s.pointerDown then
		-- a press: a press inside the dead zone behind 6 counts as starting at
		-- the bottom (tune.dial.pressArmDeg)
		s.pointerDown = true
		local pa = wtune().dial.pressArmDeg
		if pa > 0 and arm < 0 and arm > -pa then prevArm = 0 else prevArm = nil end
	end
	s.arm = arm
	local delta = 0
	if prevArm ~= nil then delta = wrap(arm - prevArm) * swing.tune.forwardSign end
	return swingInput(s, sw, delta, arm, prevArm, dt), changed
end

-- What the prompt over the clock says (scenes/throw.lua promptFor).
local function promptFor(s, sw, sol)
	local ph = sw.phase
	if ph == "winding" then
		local b = sw.back
		if b < sol.powerLo then return "WIND BACK" end
		if b <= sol.powerHi then return "FLICK!" end
		return "EASE OFF"
	elseif ph == "idle" then
		if not s.armed and (s.arm or 0) < -3 then return "CRANK DOWN" end
		return "WIND BACK"
	end
	return nil
end

-- hud.clock's state (scenes/throw.lua dialState). aiming: the throw is not
-- in the air (a recording playing back passes false).
function throw.dial(s, aiming)
	local st = {}
	local sw, sol = s.swing, s.sol
	local P
	if s.watching or (s.scripted and not aiming) then P = s.cpuPlan or (s.remote and sol) else P = sol end
	st.powerLo, st.powerHi = P and P.powerLo, P and P.powerHi
	st.releaseLo, st.releaseHi = P and P.releaseLo, P and P.releaseHi
	st.deadDeg, st.overDeg = swing.tune.startBackDeg, throw.tune.overDeg
	-- An accepted timed tap at the top of the sweep must not round up
	-- to the crank's sky penalty when its samples enter the swing.
	st.timedStopMax = throw.tune.timedLimit and (swing.tune.skyDeg - 1 / tw.tune.touch.precision) or nil
	local stop = s.lastStop
	if stop and stop > 180 then stop = 180 end
	st.lastBack, st.lastStop, st.prompt = s.lastBack, stop, nil
	if s.mode == "cpuswing" then
		st.phase, st.arm, st.crank, st.back = s.cpuPhase, s.cpuArm, 0, s.cpuBack
		st.lastBack, st.lastStop = nil, nil
	elseif aiming and s.remote then
		-- (web) someone else's dial, from their aimState
		local r = s.remote
		st.phase, st.arm, st.crank, st.back = r.phase or "idle", r.arm or 0, r.arm or 0, r.back or 0
	elseif aiming and not s.watching then
		st.phase, st.arm, st.crank, st.back = sw.phase, sw.arm, s.arm or 0, sw.back
		st.prompt = promptFor(s, sw, sol)
	elseif aiming then
		st.phase, st.arm, st.crank, st.back = "idle", 0, 0, 0
		st.prompt = "WATCH"
	else
		st.phase, st.arm, st.crank, st.back = "idle", 0, stop or 0, 0
	end
	return st
end

-- ---------- the computer's throw ----------

-- scenes/throw.lua showAim: the computer's stance and aim before it throws.
function throw.showAim(s, a)
	if s.projectile == "kubb" and not a.drill then s.drill = false end
	s.playerX, s.playerY, s.swivel, s.loftDeg = a.x, a.y, a.swivel, a.loftDeg
	local P = a.plan
	s.cpuPlan, s.cpuSpeed = P, a.speed
	if a.drill and a.drill.spin then
		s.spin = drill.plannedSpin(a.drill.spin) / plan.tune.spinPerStep
	end
	s.cpuTarget = P ~= nil and P.tx ~= nil
	-- the circle and its label move together: the label names the piece the
	-- computer aims at (a.on), not the one the circle was on before (a
	-- play-test match: four batons of a turn labelled a4 were aimed at a3)
	if s.cpuTarget then s.markerX, s.markerY, s.markerOnId = P.tx, P.ty, a.on end
	if watchedPlan(s) then
		-- Keep the camera and ARC on the same clean line. cpuLaunch still
		-- plays the actual swing, including its miss.
		s.swivel, s.release, s.aimFace = P.swivel, P.release, nil
		if s.projectile == "baton" then s.tilt = a.tilt or 0 end
		s.arcMin = plan.arcFloor({ projectile = s.projectile, px = a.x, py = a.y, tx = P.tx, ty = P.ty,
			aimZ = plan.aimZFor(a.on == "king" and "king" or "kubb"), meter = P.level.meter, law = s.law },
			plan.timedBackLimit())
	end
	aimCamera(s)
end

-- The computer's turn starts: its aim shows for tune cpuThink, then its arm
-- plays on the dial (cpuSwingTime), then it throws.
function throw.cpuBegin(s, a)
	s.watching = true
	throw.showAim(s, a)
	s.cpuAim, s.cpuWait = a, 0
	s.mode = "cputhink"
	s.scripted = true
	clearLast(s)
end

-- One frame of the computer's turn. Returns "release" when its throw leaves.
function throw.cpuFrame(s, dt)
	local t = throw.tune
	if s.mode == "cputhink" then
		s.cpuWait = s.cpuWait + dt
		aimCamera(s)
		if s.cpuWait < wtune().throw.cpuThink then return nil end
		local a = s.cpuAim
		s.cpuThrow, s.cpuT, s.cpuArm, s.cpuBack, s.cpuPhase = a, 0, 0, 0, "winding"
		s.cpuPlan = s.cpuPlan or a.plan
		s.mode = "cpuswing"
		if not a.swing then return "release" end
		return nil
	end
	if s.mode ~= "cpuswing" then return nil end
	local a = s.cpuThrow
	local back, rel = a.swing.back or 0, a.swing.releaseAngle or 0
	s.cpuT = s.cpuT + dt
	local tb = t.cpuSwingTime * t.cpuBackShare
	local u = s.cpuT
	if u < tb then
		local f = u / tb
		s.cpuArm, s.cpuPhase = -back * f * (2 - f), "winding"
		s.cpuBack = -s.cpuArm
	elseif u < t.cpuSwingTime then
		local f = (u - tb) / (t.cpuSwingTime - tb)
		s.cpuArm, s.cpuPhase, s.cpuBack = -back + (back + rel) * f * f, "swinging", back
	else
		return "release"
	end
	return nil
end

-- ---------- the launch ----------

-- The player's launch for swing result r (scenes/throw.lua launch, before
-- fire): plan.launch against the solved plan. Returns L and how.
function throw.playerLaunch(s, r)
	local kubb = s.projectile == "kubb"
	if stale(s) then replan(s) end
	local L = plan.timedLaunch(s.sol, r, s.tilt, s.spin, s)
	return L, kubb and "drill" or "baton"
end

local CLEAN = { back = 0, releaseAngle = 0, flickFrac = 1, smoothness = 1, shake = 0, pull = 1, how = "stopped" }
throw.CLEAN = CLEAN

-- The computer's launch for its throw a (scenes/throw.lua autoFire, before fire).
function throw.cpuLaunch(s, a)
	local L = {}
	local d = a.drill
	if s.projectile == "kubb" and d then
		s.markerX, s.markerY, s.markerOnId = d.markerX, s.lineY + d.markerY, nil
		if d.noseDown then
			L.speed, L.loft, L.swivel, L.tilt, L.tumble, L.legal = a.speed, a.loftDeg, a.swivel, 0, 0, true
			L.noseDown, L.rollLand, L.spin, L.wobble = d.noseDown, d.rollLand, d.spin, d.wobble
			L.scatter = d.scatter
		else
			s.stanceSet, s.arcSet, s.tilt, s.spin = false, false, 0, 0
			s.projectile, s.drill = "kubb", true
			replan(s)
			CLEAN.back, CLEAN.releaseAngle = s.sol.back, s.sol.release
			plan.launch(s.sol, CLEAN, { projectile = "kubb", tilt = 0, spin = 0, level = throw.levelFor(s) }, L)
		end
		s.drill = true
		return L, "drill"
	end
	L.speed, L.loft, L.swivel, L.tilt, L.tumble, L.legal = a.speed, a.loftDeg, a.swivel, a.tilt or 0, a.tumbleRate,
		a.legal ~= false
	L.tip = a.tip -- the square arrival's lean (plan.squareFor; nil: the hand's own)
	return L, s.projectile == "kubb" and "lob" or "baton"
end

-- ---------- the throw, whole ----------

-- How a baton met the first piece it touched (1.8.0, the recording's result.arrival): its
-- attitude in its turning plane (the plane of the throw's line dx, dy and the vertical) as
-- the world found the contact, folded to a line: att, degrees, 0 upright, 90 level and end
-- on, under 90 not yet turned level, over 90 turned past it; and turn, a word for it: SQUARE
-- within arrivalSquareDeg of level, SHORT under, PAST over. The flight's, not the plan's.
throw.arrivalSquareDeg = 20
function throw.arrivalOf(b, dx, dy)
	local a = math.deg(math.atan(b.r13 * dx + b.r23 * dy, b.r33)) % 180
	a = floor(a * 100 + 0.5) / 100
	if a >= 180 then a = 0 end
	local turn = "SQUARE"
	if a < 90 - throw.arrivalSquareDeg then turn = "SHORT" elseif a > 90 + throw.arrivalSquareDeg then turn = "PAST" end
	return { att = a, turn = turn }
end

local function copyCam(c)
	local o = {}
	for k, v in pairs(c) do o[k] = v end
	return o
end

local scaledInt, teamOf = recording.scaledInt, recording.teamOf
local itemOut, stakeItems = recording.itemOut, recording.stakeItems
throw.teamOf, throw.itemOut, throw.burstsOf = teamOf, itemOut, recording.burstsOf

-- The pitch as it stands, for the renderer (aiming).
function throw.items(s)
	local out = {}
	for _, it in ipairs(s.items) do
		out[#out + 1] = itemOut(it.id, it.kind, it.x, it.y, it.z, it.qw, it.qx, it.qy, it.qz, it.toppled)
	end
	return stakeItems(out)
end

-- Engine pieces and debris (core/match's setup shape) as the renderer's items, without
-- touching a throw's state: the pitch as it stands while nothing is set up to throw
-- (raising, punishment kubbs, the end).
function throw.itemsOf(pieces, debris, surface, G, side)
	return throw.items { items = itemsFrom(pieces, debris, surface, throw.onPitchOf(G)) }
end

-- Fire launch L (how: "baton", "drill" or "lob") from where the player
-- stands, run the world to rest and return the recording (scenes/throw.lua
-- fire, then flightUpdate's playback run to the end and landed). s.last
-- keeps what the playback camera needs.
function throw.fire(s, L, how, info)
	info = info or {}
	local t = throw.tune
	local wt = wtune().throw
	local aimCamNow
	-- the follow camera starts from the aim camera as it is in first person
	s.camMix, s.planHeld, s.shF = 0, false, nil
	aimCamera(s)
	aimCamNow = copyCam(s.aimCam)
	local fl = flight.new(s.law)
	local kubb = how ~= "baton"
	local drilling = how == "drill"
	if drilling and not s.projectileId then
		s.drillSeq = s.drillSeq + 1
		s.drillId = "d" .. s.drillSeq
	end
	s.thisDrill = drilling
	local id = s.projectileId or (drilling and s.drillId) or nil
	local tumble = drilling and 0 or (L.tumble or 0)
	local tilt = kubb and 0 or (L.tilt or 0)
	-- a baton's hand (flight.handAt): from the planned distance, the stance to
	-- the circle, as plan.solve has it; a kubb leaves at the feet as before
	local handZ, handFwd, handTip = nil, nil, nil
	if not kubb then
		local _
		handZ, handFwd, _, _, handTip = plan.handAt(sqrt((s.markerX - s.playerX) ^ 2 + (s.markerY - s.playerY) ^ 2), s.law, L.tip ~= nil, s.playerY)
		-- the square arrival (plan.squareFor): the launch says how the baton leaned as the
		-- hand let go (L.tip, the action's launch.tip); a launch without it, the hand's own
		if L.tip ~= nil then handTip = L.tip end
	end
	flight.launch(fl, s.playerX, s.playerY, L.swivel, L.loft, L.speed, tumble, tilt, handZ, handFwd, handTip)
	-- In practice the six batons stay where they landed. Pick up the oldest
	-- for the seventh throw, retaining every other body in the solver.
	if not kubb and not s.projectileId then
		s.practiceBaton = (s.practiceBaton or 0) % 6 + 1
		id = s.practiceBaton == 1 and "baton" or ("baton" .. s.practiceBaton)
		for i, it in ipairs(s.items) do
			if it.id == id then table.remove(s.items, i); break end
		end
	end
	local pieces = {}
	for i, it in ipairs(s.items) do
		pieces[i] = { id = it.id, kind = it.kind, x = it.x, y = it.y, z = it.z,
			qw = it.qw, qx = it.qx, qy = it.qy, qz = it.qz, toppled = it.toppled, seatAnchor = it.seatAnchor }
	end
	local w = phys.new { surface = s.surface, pieces = pieces, windX = s.windX, windY = s.windY,
		ground = s.ground, scene = s.scene, side = s.side }
	local b
	if kubb then
		if drilling then
			b = phys.launchDrill(w, id, s.playerX, s.playerY, L.swivel, L.loft, L.speed, L.noseDown, L.rollLand,
				L.spin, L.wobble, L.scatter)
		else
			b = phys.launchKubb(w, id, s.playerX, s.playerY, L.swivel, L.loft, L.speed, tumble)
		end
	else
		b = phys.launchBaton(w, s.playerX, s.playerY, L.swivel, L.loft, L.speed, tumble, tilt, id, handZ, handFwd, handTip)
	end
	-- Listen after the solver. Keep one strike per unordered pair, taking
	-- the strongest contact point of its first pressing step (N s).
	local contacts, pairsSeen, batonLanding = {}, {}, nil
	-- how the baton arrived (1.8.0): its attitude in its turning plane as it first meets
	-- another piece, folded to a line (throw.arrivalOf); read from the world, never set
	local arrival = nil
	local adx, ady = math.sin(L.swivel), math.cos(L.swivel)
	w.onContact = function(time, a, other, impulse)
		if other and not arrival and not kubb and (a == b or other == b) then
			arrival = throw.arrivalOf(b, adx, ady)
		end
		local strength = min(1, impulse / 2)
		if not other then
			if a == b and a.kind == "baton" then
				if not batonLanding then
					batonLanding = { t = time, surface = s.surface, strength = strength }
				elseif batonLanding.t == time then
					batonLanding.strength = max(batonLanding.strength, strength)
				end
			end
			return
		end
		local key = min(a.index, other.index) * w.n + max(a.index, other.index)
		local e = pairsSeen[key]
		if not e then
			e = { t = time, a = a.kind, b = other.kind, idA = a.id, idB = other.id, strength = strength }
			pairsSeen[key] = e
			contacts[#contacts + 1] = e
		elseif e.t == time then
			e.strength = max(e.strength, strength)
		end
	end
	-- ground impacts, only when asked (throw.impacts): for a scene that rings, puffs or
	-- sprays where something meets the ground. One per piece per strike: the touches
	-- within impactGap of its first make one, at the strongest point. In the throw's
	-- frame, on the recording's clock; never in a snapshot, an action or a hash
	local impacts, lastImpact = nil, nil
	if throw.impacts then
		impacts, lastImpact = {}, {}
		w.onGround = function(time, a, impulse, px, py, speed)
			if speed < t.impactSpeed then return end
			local e = lastImpact[a]
			if e and time - e.t <= t.impactGap then
				if impulse > e.impulse then e.x, e.y, e.impulse = px, py, impulse end
				if speed > e.speed then e.speed = speed end
				return
			end
			if #impacts >= t.impactMax then return end
			e = { t = time, x = px, y = py, id = a.id, with = a.kind, thrown = a == b, speed = speed,
				impulse = impulse }
			lastImpact[a] = e
			impacts[#impacts + 1] = e
		end
	end
	local pb = playback.new(w, wt.frameDt)
	-- (1.7.0) in a sliced job (session/slice, docs/SESSION.md "Sliced throws") the world goes
	-- to rest a slice at a time, and showAt plays what is computed so far (s.flight); the
	-- same steps in the same order either way, so nothing below can tell the difference
	if slice.running() then
		s.flight = { pb = pb, w = w, fl = fl, b = b, aimCam = aimCamNow, side = (fl.lx > 0) and 1 or -1, how = how,
			launchX = s.playerX, launchY = s.playerY }
	end
	slice.rest(pb)
	s.flight = nil
	w.onContact = nil
	w.onGround = nil
	if impacts then
		for _, e in ipairs(impacts) do
			e.strength = min(1, e.impulse / 2)
			e.impulse = nil
		end
	end
	s.throws = s.throws + 1
	local legal = L.legal ~= false
	-- landed (scenes/throw.lua): the result, the distance, the rest distance
	local res = phys.result(w)
	local fc = w.firstContact
	local ex, ey
	if fc then ex, ey = fc.x, fc.y
	else
		local x, y = playback.pose(pb, b.index, pb.frames)
		ex, ey = x, y
	end
	local distance = sqrt((ex - fl.ox) ^ 2 + (ey - fl.oy) ^ 2)
	local down = #res.toppled
	local hit = w.firstHit and w.firstHit.with or nil
	local restCm, restText, restX, restY
	if drilling then
		local rb = res.bodies[b.id]
		restX, restY = rb.x, rb.y
		restCm = floor(100 * sqrt((restX - s.markerX) ^ 2 + (restY - s.markerY) ^ 2) + 0.5)
		restText = (restCm < 100) and fmt("%d CM AWAY", restCm) or fmt("%.1f M AWAY", restCm / 100)
	end
	-- the pieces where they came to rest (landed)
	for _, it in ipairs(s.items) do
		local rb = res.bodies[it.id]
		if rb then
			it.x, it.y, it.z, it.qw, it.qx, it.qy, it.qz = rb.x, rb.y, rb.z, rb.qw, rb.qx, rb.qy, rb.qz
			it.toppled = rb.toppled
			it.seatAnchor = rb.seatAnchor
		end
	end
	if kubb then
		local rb = res.bodies[b.id]
		s.projItem = { id = b.id, kind = "kubb", x = rb.x, y = rb.y, z = rb.z, qw = rb.qw, qx = rb.qx,
			qy = rb.qy, qz = rb.qz, toppled = rb.toppled, seatAnchor = rb.seatAnchor }
	else
		s.projItem = nil
	end
	if not kubb and not s.projectileId then
		local resting = res.bodies[b.id]
		resting.id = b.id
		s.items[#s.items + 1] = newItem(resting)
	end
	local flag
	if not legal then flag = "HELICOPTER"
	elseif drilling then flag = nil
	elseif down > 0 then flag = down .. " DOWN"
	else flag = "MISS" end

	local rec, bursts, hitAt = recording.make(pb, how, info,
		{ x = s.playerX, y = s.playerY, speed = L.speed, loft = L.loft, swivel = L.swivel, tilt = tilt,
			tumble = tumble, legal = legal },
		{ x = fl.lx, y = fl.ly, T = fl.T },
		{
			flag = flag, legal = legal, down = down, toppled = res.toppled, hit = hit,
			distance = distance, landX = ex, landY = ey,
			restCm = restCm, restText = restText, restX = restX, restY = restY,
			back = info.back, stop = info.stop, arrival = arrival,
		},
		{ contacts = contacts, batonLanding = batonLanding, impacts = impacts },
		drilling and { x = s.markerX, y = s.markerY, r = t.markerRadius } or nil)
	-- what the playback camera needs (not in the recording)
	s.last = {
		pb = pb, w = w, fl = fl, b = b, aimCam = aimCamNow, rec = rec, bursts = bursts,
		hitAt = hitAt, side = (fl.lx > 0) and 1 or -1, kubb = kubb, drilling = drilling,
		markerX = s.markerX, markerY = s.markerY, res = res,
	}
	s.lastSlew = nil
	s.result = res
	s.lastDrilledBody = drilling and b.id or nil
	return rec, res, legal
end

-- Practice, once the throw is at rest (scenes/throw.lua throw.update's rest
-- branch): a drilled kubb becomes a piece (the oldest past drillKeep goes),
-- or all far base kubbs down stands the pitch up again; the circle stays on
-- its target while it stands, else the nearest one.
function throw.afterRest(s)
	resetSwing(s)
	if s.thisDrill then
		local it = s.projItem
		s.projItem = nil
		if it then
			it.drilled = true
			s.items[#s.items + 1] = it
			local n = 0
			for _, x in ipairs(s.items) do if x.drilled then n = n + 1 end end
			if n > throw.tune.drillKeep then
				for i, x in ipairs(s.items) do
					if x.drilled then table.remove(s.items, i) break end
				end
			end
		end
	else
		local any, all = false, true
		for _, it in ipairs(s.items) do
			if it.base then
				any = true
				if not it.toppled then all = false end
			end
		end
		if any and all then throw.standUp(s) end
	end
	s.thisDrill = false
	updateTargets(s)
	if not s.drill then retarget(s, true) end
	s.planDirty = true
	replan(s)
	aimCamera(s)
end

-- ---------- playback ----------

-- The impact camera's aim point slews toward the hit at focusSpeed m/s of
-- real time while the picture plays at playback.speed. On the Playdate it
-- moves a step each device frame; here it is integrated once, in fixed real
-- steps (tune.throw.slewDt), so the camera is a function of shown time.
-- The slew's points for L (fl, w, bursts, hitAt), over a recording of dur s, as far as
-- shown time upTo (math.huge: the whole throw). A point depends only on those before it,
-- so the table to upTo is the start of the whole one.
local function slewBuild(L, dur, upTo)
	local t = throw.tune
	local dt = wtune().throw.slewDt
	local fl, w = L.fl, L.w
	local ts, xs, ys = { 0 }, { fl.lx }, { fl.ly }
	local fx, fy, sh = fl.lx, fl.ly, 0
	local bursts = L.bursts
	local orbitFrom = nil
	if t.swingDeg ~= 0 and bursts[1] and not bursts[1].takenBack then orbitFrom = bursts[1].start end
	local n = 1
	for _ = 1, 20000 do
		sh = min(dur, sh + dt * playback.speed(sh, L.hitAt))
		local tx, ty = fl.lx, fl.ly
		local hit = w.firstHit
		if hit then tx, ty = hit.x, hit.y end
		if orbitFrom and sh >= orbitFrom then
			-- the half circle goes round the piece its burst is for (the latest started)
			local B = bursts[1]
			for i = 2, #bursts do if bursts[i].start <= sh then B = bursts[i] end end
			tx, ty = B.anchor.x, B.anchor.y
		end
		local dx, dy = tx - fx, ty - fy
		local d, step = sqrt(dx * dx + dy * dy), t.focusSpeed * dt
		if d > step then dx, dy = dx * step / d, dy * step / d end
		fx, fy = fx + dx, fy + dy
		n = n + 1
		ts[n], xs[n], ys[n] = sh, fx, fy
		if sh >= dur and d <= step then break end
		if sh > upTo then break end
	end
	return { t = ts, x = xs, y = ys, n = n, orbitFrom = orbitFrom }
end

local function slewTable(s)
	local L = s.last
	if L.slew then return L.slew end
	L.slew = slewBuild(L, L.pb.frames * L.pb.frameDt, math.huge)
	return L.slew
end

local function focusAt(sl, t)
	local ts = sl.t
	if t <= ts[1] then return sl.x[1], sl.y[1] end
	if t >= ts[sl.n] then return sl.x[sl.n], sl.y[sl.n] end
	local lo, hi = 1, sl.n
	while hi - lo > 1 do
		local mid = (lo + hi) // 2
		if ts[mid] <= t then lo = mid else hi = mid end
	end
	local t0, t1 = ts[lo], ts[hi]
	local a = (t1 > t0) and (t - t0) / (t1 - t0) or 1
	return sl.x[lo] + (sl.x[hi] - sl.x[lo]) * a, sl.y[lo] + (sl.y[hi] - sl.y[lo]) * a
end

-- The pieces, the cameras and the burst of L (pb, w, fl, b, aimCam, side, bursts, hitAt)
-- at shown time t, its slew sl, over dur s.
local function shownAt(L, sl, t, dur)
	local tt = throw.tune
	local pb, w, fl = L.pb, L.w, L.fl
	if t < 0 then t = 0 elseif t > dur then t = dur end
	local items = {}
	for i = 1, w.n do
		local bd = w.bodies[i]
		if not bd.static then
			local x, y, z, qw, qx, qy, qz = playback.poseAt(pb, i, t)
			local toppled = bd.wasToppled or (bd.toppleT ~= nil and bd.toppleT <= t)
			items[#items + 1] = itemOut(bd.id, bd.kind, x, y, z, qw, qx, qy, qz, toppled)
		end
	end
	stakeItems(items)
	-- the cameras (scenes/throw.lua flightUpdate and the follow in throw.update)
	local focusX, focusY = focusAt(sl, t)
	local orbit, open = 0, 0
	if sl.orbitFrom and t >= sl.orbitFrom then
		open = camera.smooth((t - sl.orbitFrom) / tt.swingTime)
		orbit = rad(tt.swingDeg) * open
	end
	local impactCam = camera.new()
	camera.impact(impactCam, focusX, focusY, fl.dx, fl.dy, L.side, orbit, open)
	local bx, by, bz = playback.poseAt(pb, L.b.index, t)
	local progress = (fl.T <= 0) and 1 or max(0, min(1, t / fl.T))
	local fc = w.firstContact
	if fc and t >= fc.t then
		local dx, dy = bx - focusX, by - focusY
		local d, R = sqrt(dx * dx + dy * dy), tt.frameRadius
		if d > R then bx, by = focusX + dx * R / d, focusY + dy * R / d end
	end
	local view = camera.new()
	camera.follow(view, L.aimCam, impactCam, progress, bx, by, bz)
	local burst = nil
	for _, e in ipairs(L.bursts) do
		if e.start <= t then burst = e.kind end
	end
	return {
		t = t, done = t >= dur, speed = playback.speed(t, L.hitAt),
		camera = view, items = items, projectileIds = { L.b.id }, burst = burst,
	}
end

-- A sliced throw in flight (1.7.0, docs/SESSION.md "Sliced throws"): the recording so far
-- at shown time t. t past what is computed holds the newest computed frame (held = true);
-- computed is the shown time computed so far; provisional: the camera's hit and orbit and
-- the burst are the throw as far as it has run (the Playdate's rule, core/burstpick), and
-- are the whole throw's once complete. done is never true in flight.
local function flightAt(s, t)
	local F = s.flight
	local pb, w = F.pb, F.w
	local computed = pb.frames * pb.frameDt
	local held = t > computed
	if t < 0 then t = 0 elseif held then t = computed end
	local L = { pb = pb, w = w, fl = F.fl, b = F.b, aimCam = F.aimCam, side = F.side,
		bursts = throw.burstsOf(w, pb, F.how, false), hitAt = w.firstHit and w.firstHit.t or nil }
	local r = shownAt(L, slewBuild(L, computed, t), t, computed)
	r.done, r.held, r.computed, r.provisional = false, held, computed, true
	return r
end

-- The last throw at shown time t (s from the release): the camera, every
-- piece's pose, the playback speed there and the dial. A sliced throw in flight: flightAt.
function throw.showAt(s, t)
	if s.flight then return flightAt(s, t) end
	local L = s.last
	if not L then return nil end
	local pb = L.pb
	return shownAt(L, slewTable(s), t, pb.frames * pb.frameDt)
end

-- The last throw's projectile at t s (clamped to the recording), in the thrower's frame,
-- and the recording's duration (1.4.1, the end camera's follow: session/api). nil when
-- there is no last throw. A sliced throw in flight: its recording so far.
function throw.projectileAt(s, t)
	local L = s.flight or s.last
	if not L or not L.b or not L.b.index then return nil end
	local pb = L.pb
	local dur = pb.frames * pb.frameDt
	if t < 0 then t = 0 elseif t > dur then t = dur end
	local x, y, z = playback.poseAt(pb, L.b.index, t)
	return x, y, z, dur
end

-- ---------- the throw to go (1.4.0) ----------

-- The half turn of a pose (core/frame, "B": its own inverse) when `turn`.
local function turned(turn, x, y, z, qw, qx, qy, qz)
	if not turn then return x, y, z, qw, qx, qy, qz end
	return -x, pitch.length - y, z, -qz, -qy, qx, qw
end

-- Final poses for a report, read directly from the recorded throw's physics results.
-- In an opening recording each moving body (and the king) names the trial it came
-- from. The remaining pieces and stakes belong to the recording's own side.
function throw.reportItems(rec, source)
	local items, seen = {}, {}
	local function add(it, last, turn)
		local b = last.res.bodies[it.id]
		local x, y, z, qw, qx, qy, qz = turned(turn, b.x, b.y, b.z, b.qw, b.qx, b.qy, b.qz)
		items[#items + 1] = { id = it.id, kind = it.kind, team = it.team, x = x, y = y, z = z,
			qw = qw, qx = qx, qy = qy, qz = qz, toppled = b.toppled }
	end
	local own = source
	if rec.kind == "togo" then
		own = source.lasts[source.side]
		for _, it in ipairs(rec.bodies) do
			add(it, source.lasts[it.by], it.by ~= source.side)
			seen[it.id] = true
		end
	end
	for _, it in ipairs(rec.items) do
		if not seen[it.id] then add(it, own, false) end
	end
	return items
end

-- Which bodies of the two throws to go are shown (one recording, docs/SESSION.md "The
-- throw to go"): every body that moved in either throw, each kubb from the first throw
-- (A's, then B's) that moved it, and the king from `kingFrom`'s throw only (the two
-- batons were thrown on two worlds: two kings cannot both be drawn). A list of
-- { side, i } in a fixed order.
local function togoBodies(lasts, kingFrom)
	local out, taken = {}, {}
	for _, S in ipairs { "A", "B" } do
		local L = lasts[S]
		if L then
			local w, pb = L.w, L.pb
			for i = 1, w.n do
				local bd, r = w.bodies[i], pb.rec[i]
				local keep = r.start >= 0 and not bd.static
				if bd.kind == "king" then keep = S == kingFrom end
				if keep and bd.kind ~= "baton" and taken[bd.id] then keep = false end
				if keep then
					taken[bd.id] = true
					out[#out + 1] = { side = S, i = i }
				end
			end
		end
	end
	return out
end

-- The two throws to go as one recording in `side`'s view frame: lasts = { A = s.last,
-- B = s.last } (each throw.fire's on its own throw state), kingFrom the throw whose king
-- is shown, result the verdict's table. The shape of throw.fire's recording, with
-- kind = "togo", the two batons in `projectiles` and both launches in `launches`.
function throw.togoRecording(lasts, side, kingFrom, result)
	local wt = wtune().throw
	local K = 10 ^ wt.poseDecimals
	local frames = 0
	for _, S in ipairs { "A", "B" } do
		if lasts[S] and lasts[S].pb.frames > frames then frames = lasts[S].pb.frames end
	end
	local bodies = {}
	for _, e in ipairs(togoBodies(lasts, kingFrom)) do
		local L = lasts[e.side]
		local bd, r = L.w.bodies[e.i], L.pb.rec[e.i]
		local d, parts = r.data, {}
		local turn = e.side ~= side
		for j = 1, #d, 7 do
			local x, y, z, qw, qx, qy, qz = turned(turn, d[j], d[j + 1], d[j + 2], d[j + 3], d[j + 4], d[j + 5], d[j + 6])
			local n = #parts
			parts[n + 1], parts[n + 2], parts[n + 3] = scaledInt(x, K), scaledInt(y, K), scaledInt(z, K)
			parts[n + 4], parts[n + 5], parts[n + 6], parts[n + 7] = scaledInt(qw, K), scaledInt(qx, K),
				scaledInt(qy, K), scaledInt(qz, K)
		end
		bodies[#bodies + 1] = {
			id = bd.id, kind = bd.kind, team = teamOf(bd.id, bd.kind), start = r.start, frames = #d // 7,
			poses = tw.web.json.raw("[" .. table.concat(parts, ",") .. "]"),
			touchT = bd.touchT, toppleT = bd.toppleT, thrown = bd == L.w.projectile, by = e.side,
		}
	end
	local own = lasts[side] or lasts[side == "A" and "B" or "A"]
	local items0 = {}
	for _, it in ipairs(own.rec.items) do
		local o = {}
		for k, v in pairs(it) do o[k] = v end
		if own ~= lasts[side] and o.kind ~= "stake" then
			o.x, o.y, o.z, o.qw, o.qx, o.qy, o.qz = turned(true, o.x, o.y, o.z, o.qw, o.qx, o.qy, o.qz)
		end
		items0[#items0 + 1] = o
	end
	local launches, projectiles = {}, {}
	for _, S in ipairs { "A", "B" } do
		local L = lasts[S]
		if L then
			local l = {}
			for k, v in pairs(L.rec.launch) do l[k] = v end
			if S ~= side then l.x, l.y = -l.x, pitch.length - l.y end
			l.swivel = l.swivel -- (an angle in the thrower's own frame, as a throw's)
			launches[S] = l
			projectiles[S] = { id = L.b.id, kind = "baton", how = "baton" }
		end
	end
	return {
		kind = "togo", frameDt = wt.frameDt, frames = frames, duration = frames * wt.frameDt, poseScale = K,
		projectile = { id = "togo", kind = "baton", how = "togo" }, projectiles = projectiles,
		items = items0, bodies = bodies, launches = launches,
		result = result,
		timeline = { touches = {}, bursts = {}, contacts = {} },
	}
end

-- The throws to go at shown time t, as throw.showAt's (camera: the caller's, fixed):
-- every piece's pose in `side`'s frame.
function throw.togoShowAt(lasts, side, kingFrom, t)
	local dur, projectileIds = 0, {}
	for _, S in ipairs { "A", "B" } do
		local L = lasts[S]
		if L then
			dur = max(dur, L.pb.frames * L.pb.frameDt)
			projectileIds[#projectileIds + 1] = L.b.id
		end
	end
	if t < 0 then t = 0 elseif t > dur then t = dur end
	local items, seen = {}, {}
	for _, e in ipairs(togoBodies(lasts, kingFrom)) do
		local L = lasts[e.side]
		local bd = L.w.bodies[e.i]
		local x, y, z, qw, qx, qy, qz = turned(e.side ~= side, playback.poseAt(L.pb, e.i, t))
		local toppled = bd.wasToppled or (bd.toppleT ~= nil and bd.toppleT <= t)
		items[#items + 1] = itemOut(bd.id, bd.kind, x, y, z, qw, qx, qy, qz, toppled)
		if bd.kind ~= "baton" then seen[bd.id] = true end
	end
	-- the pieces that did not move, from the shown side's own throw (or the other's, turned)
	local own = lasts[side] or lasts[side == "A" and "B" or "A"]
	local turn = own ~= lasts[side]
	for i = 1, own.w.n do
		local bd = own.w.bodies[i]
		if not bd.static and bd.kind ~= "baton" and not seen[bd.id] then
			local x, y, z, qw, qx, qy, qz = turned(turn, playback.poseAt(own.pb, i, 0))
			items[#items + 1] = itemOut(bd.id, bd.kind, x, y, z, qw, qx, qy, qz, bd.wasToppled)
		end
	end
	stakeItems(items)
	return { t = t, done = t >= dur, speed = 1, items = items, projectileIds = projectileIds }
end

tw.web.throw = throw
