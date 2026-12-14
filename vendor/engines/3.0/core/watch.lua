-- Watching the other side throw (1.13.2; docs/SESSION.md "A view from one side"): cameras
-- that stand in for the end camera (camera.fromEnd, kind "end") while the other side's
-- recording plays, chosen by setView's `watch`. Pure Lua 5.4; drawing only (no camera is
-- in a hash). In core/ since 1.13.3 so the Playdate carries it too (`tw.watch`);
-- session/watch.lua keeps the session's name for it, `tw.web.watch`.
--
-- The owner, 2026-12-04, on the end camera: "too far back ... a wide angle to the camera
-- that seems strange ... you really can't see the movement ... we should not be seeing
-- first person through the computer ... let's do something that's more visually
-- interesting". Then, of the web's trial of these: "TV is great! iPhone and TV for sure
-- should get it". Built on the web first (its src/game/watch-cam.js, web 1.31.0), number for
-- number:
--
--   near    the viewer's end, a step in and to the side, a 40 degree lens that follows
--           the projectile and settles on where it struck
--   side    a broadcast camera on the sideline nearer the strike, level with the projectile
--           and moving with it down the pitch, still once it has struck
--   target  low behind where it strikes, looking back up the pitch at the thrower
--   tv      a director: a shot list for each throw from the three, picked from the throw's
--           launch (so a replay cuts the same way); a throw that strikes something cuts
--           once, a moment before the strike, so the slow motion plays on the second angle
--
-- Each is a function of the recording and the shown time alone. The view frame throughout:
-- the viewer's baseline at y = 0, the pitch running to +y.
import "core/tw"
import "core/camera"

local camera = tw.camera
local sqrt, tan, min, max, floor, abs = math.sqrt, math.tan, math.min, math.max, math.floor, math.abs

local watch = {}

watch.MODES = { near = true, side = true, target = true, tv = true }

watch.tune = {
	sampleDt = 0.05, -- s between the track's samples, taken once a recording
	smooth = 0.18,   -- s of track the followed point is averaged over (a head that lags a little)
	settle = 0.45,   -- s after the strike over which the look eases onto it
	reach = 1,       -- m: after the strike the look goes at most this far toward the rest spot
	ycy = 0.56,      -- the principal point's share of the box's height, from its top
	near = { back = 0.4, side = 0.9, height = 1.55, hfov = 40 },
	side = { off = 4.2, height = 1.15, lead = 1.3, hfov = 52, minY = -0.5, maxY = 9.5 },
	target = { back = 2.6, side = 0.9, height = 0.55, hfov = 50, launchZ = 1.1, clear = 1.5,
		launchEase = 0.25 },
	-- the director's shot lists, and its cut
	shots = {
		baton = { { "side" }, { "near", "target" }, { "side", "target" }, { "target" }, { "side", "near" },
			{ "near" } },
		miss = { { "side" }, { "near" }, { "side" } },
		kubb = { { "near" }, { "side" }, { "near", "side" } },
	},
	cutLead = 0.22, -- s before the strike the cut comes
	cutMin = 0.45,  -- s: a flight that strikes sooner is one shot
}

local function smooth(s)
	if s <= 0 then return 0 elseif s >= 1 then return 1 end
	return s * s * (3 - 2 * s)
end
local function lerp(a, b, k) return a + (b - a) * k end
local function clamp(v, lo, hi) return min(hi, max(lo, v)) end
local function sign(v) if v > 0 then return 1 elseif v < 0 then return -1 end return 0 end

-- The projectile's track in the view frame: `sample(t)` gives x, y, z (or nil), the
-- recording lasts dur s. { dt, n, xs, ys, zs, dur } or nil.
function watch.track(sample, dur)
	if not dur or dur <= 0 then return nil end
	local dt = watch.tune.sampleDt
	local xs, ys, zs = {}, {}, {}
	local t, n = 0, 0
	while t < dur + dt do
		local x, y, z = sample(min(t, dur))
		if not x then break end
		n = n + 1
		xs[n], ys[n], zs[n] = x, y, z
		t = t + dt
	end
	if n < 2 then return nil end
	return { dt = dt, n = n, xs = xs, ys = ys, zs = zs, dur = dur }
end

local function at(tr, t)
	local f = max(0, t / tr.dt)
	local last = tr.n
	local i = min(last, floor(f) + 1)
	local j = min(last, i + 1)
	local k = min(1, f - (i - 1))
	return lerp(tr.xs[i], tr.xs[j], k), lerp(tr.ys[i], tr.ys[j], k), lerp(tr.zs[i], tr.zs[j], k)
end

local function followed(tr, t)
	local n, sm = 6, watch.tune.smooth
	local x, y, z = 0, 0, 0
	for i = 0, n - 1 do
		local px, py, pz = at(tr, max(0, t - sm * i / (n - 1)))
		x, y, z = x + px, y + py, z + pz
	end
	return x / n, y / n, z / n
end

-- Where the throw is going: the recording's first hit (view frame), else its first
-- contact or landing, else where it came to rest. { x, y, z, t, rx, ry }.
function watch.goal(rec, tr)
	local rx, ry = at(tr, tr.dur)
	local tl = rec and rec.timeline or {}
	local h = tl.firstHit
	if h and h.x then
		return { x = h.x, y = h.y, z = h.z or 0.1, t = h.t, rx = rx, ry = ry, hit = true }
	end
	local c = tl.firstContact
	local land = (c and c.x) and c or rec.landing
	return {
		x = land and land.x or rx, y = land and land.y or ry, z = 0.1,
		t = (c and c.t) or (rec.landing and rec.landing.T) or tr.dur,
		rx = rx, ry = ry, hit = false,
	}
end

local function lookPoint(tr, goal, t)
	local x, y, z = followed(tr, t)
	local k = smooth((t - goal.t) / watch.tune.settle)
	if k <= 0 then return x, y, z end
	local dx, dy = goal.rx - goal.x, goal.ry - goal.y
	local d = sqrt(dx * dx + dy * dy)
	local reach = min(watch.tune.reach, d / 2)
	if d > 1e-6 then dx, dy = dx / d * reach, dy / d * reach end
	return lerp(x, goal.x + dx, k), lerp(y, goal.y + dy, k), lerp(z, 0.15, k)
end

-- The lens: hfov degrees across the box, its principal point in the middle across and a
-- little under the middle down.
local function lens(c, box, hfov)
	local w = max(1, box.right - box.left)
	c.f = w / 2 / tan(hfov * math.pi / 360)
	c.cx = (box.left + box.right) / 2
	c.cy = box.top + (box.bottom - box.top) * watch.tune.ycy
	return c
end

-- A small hash of the throw's launch (FNV-1a over its numbers to 1e-4): which shot list.
local function pickOf(rec, n)
	local l = rec.launch or {}
	local v = { l.speed, l.loft, l.swivel, l.x, l.tilt, rec.duration }
	local h = 0x811C9DC5 -- 2166136261, in hex so a 32-bit integer build reads it as one
	for i = 1, 6 do
		local x = tonumber(v[i]) or 0
		local q = floor(x * 1e4 + 0.5) & 0xffffffff
		h = ((h ~ (q & 0xffff)) * 16777619) & 0xffffffff
		h = ((h ~ (q >> 16)) * 16777619) & 0xffffffff
	end
	return h % n
end

-- The director's angle at t. pick: the recording the shot list is picked from (its
-- launch in the thrower's own frame, so every viewer sees the same cuts), else rec.
function watch.directed(rec, goal, t, pick)
	local p = rec.projectile
	local kubb = p and p.kind and p.kind ~= "baton"
	local list = kubb and watch.tune.shots.kubb or goal.hit and watch.tune.shots.baton or watch.tune.shots.miss
	local plan = list[pickOf(pick or rec, #list) + 1]
	if #plan < 2 or goal.t < watch.tune.cutMin then return plan[1] end
	if t < goal.t - watch.tune.cutLead then return plan[1] end
	return plan[2]
end

-- The camera for `mode` at t s of the recording (view frame), into c (a new camera when
-- nil): rec is the recording (its landing and timeline in the view frame, its launch read
-- for the director only), tr its track (watch.track), box the frame px it is fitted to,
-- pick as watch.directed's. Returns c (kind "watch", `shot` the angle shown) or nil.
function watch.camera(c, mode, rec, tr, t, box, pick)
	if not watch.MODES[mode] or not tr then return nil end
	local goal = watch.goal(rec, tr)
	if mode == "tv" then mode = watch.directed(rec, goal, t, pick) end
	local lx, ly = at(tr, 0)
	local ax, ay, az = lookPoint(tr, goal, t)
	c = c or camera.new()
	local tu = watch.tune
	if mode == "near" then
		local n = tu.near
		local s = goal.x > 0 and -1 or 1
		camera.lookAt(c, s * n.side, -n.back, n.height, ax, ay, az)
		lens(c, box, n.hfov)
	elseif mode == "side" then
		local n = tu.side
		local s = goal.x >= 0 and 1 or -1
		local dir = sign(goal.y - ly)
		if dir == 0 then dir = -1 end
		local _, fy = followed(tr, min(t, goal.t))
		local ey = clamp(fy - dir * n.lead, n.minY, n.maxY)
		camera.lookAt(c, s * n.off, ey, n.height, ax, ay, az)
		lens(c, box, n.hfov)
	else
		local n = tu.target
		local ux, uy = goal.x - lx, goal.y - ly
		local un = sqrt(ux * ux + uy * uy)
		if un == 0 then un = 1 end
		ux, uy = ux / un, uy / un
		local s = goal.x >= 0 and 1 or -1
		local su = sign(uy)
		if su == 0 then su = 1 end
		local ex = goal.x + ux * n.back - uy * n.side * s * su
		local ey = goal.y + uy * n.back
		-- at the release it looks at the thrower, then follows the projectile in
		local k0 = smooth(t / n.launchEase)
		local px, py, pz = lerp(lx, ax, k0), lerp(ly, ay, k0), lerp(n.launchZ, az, k0)
		-- never closer than `clear`: a projectile coming at the lens is let past
		local dx, dy = px - ex, py - ey
		local dd = sqrt(dx * dx + dy * dy)
		if dd < n.clear then
			local k = smooth((n.clear - dd) / 1.0)
			px, py, pz = lerp(px, goal.x, k), lerp(py, goal.y, k), lerp(pz, 0.15, k)
		end
		camera.lookAt(c, ex, ey, n.height, px, py, pz)
		lens(c, box, n.hfov)
	end
	c.kind = "watch"
	c.shot = mode
	return c
end

tw.watch = watch
