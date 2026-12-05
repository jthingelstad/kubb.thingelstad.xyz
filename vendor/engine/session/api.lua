-- The one door from JavaScript (docs/SESSION.md "The API"): kubbCall(method,
-- argsJson) -> resultJson. One session per Lua state. Every call is
-- protected: a Lua error comes back as {"error": "..."}, which src/engine
-- throws as a JavaScript Error. snapshot returns the snapshot text itself;
-- restore takes it as its argument. "pitch.<name>" calls are the pitch's (pitch/api.lua);
-- "room.<name>" is their old spelling (before 0.13) and reaches the same calls.
-- "names.<name>" are generated names' (session/names.lua, docs/SESSION.md "Names").
-- "neighbours.<name>" are the Tournament's neighbouring pitches (session/neighbours.lua,
-- docs/SESSION.md "Neighbours", since 0.15.1): no session needed, and none touched.
-- "record.<name>" is record mode (session/record.lua, docs/RECORD.md, since 1.1.0): a real
-- game scored throw by throw, held apart from the session.
import "core/tw"
import "version"
import "session/json"
import "session/session"
import "session/wide"
import "session/watch"
import "session/replay"
import "session/check"
import "session/names"
import "session/neighbours"
import "session/record"
import "session/trust"
import "session/slice"
import "core/wood"
import "core/palette"
import "core/field"
import "pitch/api"

local json, session, wide, replay, check = tw.web.json, tw.web.session, tw.web.wide, tw.web.replay, tw.web.check
local slice = tw.web.slice

local api = {}
local S = nil

local function need()
	assert(S, "no session: call new or restore first")
	return S
end

-- A replay (session/replay.lua) while one is loaded: its session is S, and nothing may
-- act in it (every call that would change the match but the replay's own is refused).
local R = nil

local function act()
	assert(not R, "a replay is read only")
	return need()
end

local M = {}

-- ---------- sliced computations (session/slice, 1.7.0; docs/SESSION.md "Sliced throws") ----------
-- A call given `slice` (true, or { budgetMs } or { steps }) that computes a throw or more
-- runs as a job: the call returns once its first slice is spent, with `inFlight` and
-- `flight`, and `advance` runs the next slices; the call's own answer comes from the
-- `advance` (or `finish`) that completes it, merged with what the first answer said. One
-- job at a time per Lua state, bound to the session it runs on. While it is in flight only
-- the calls below are taken: the rest of the match cannot change under it.
local J = nil   -- { job, method, head, post }

-- Taken while a job is in flight: read only, view settings, the job's own calls, and the
-- calls that replace the session (they drop the job with it).
local IN_FLIGHT_OK = {
	advance = true, finish = true, flight = true, showAt = true, need = true, view = true, frameView = true,
	aim = true, aimState = true, engineVersion = true, scenes = true, setWide = true, setView = true,
	setImpacts = true, setClient = true, recording = true, sheet = true, reasons = true, replayInfo = true,
	checkStart = true, renameStart = true, snapshotExpand = true,
	new = true, restore = true, restorePractice = true, replayLoad = true,
}
-- Refused as an action is ({ ok = false, why, inFlight }), not as an error.
local IN_FLIGHT_REFUSED = { apply = true, applyFrom = true, cpuPlay = true, togoSeal = true }

local function inFlightWhy()
	return "a " .. J.method .. " is in flight: advance or finish it first"
end

local function budgetArg(b)
	if type(b) ~= "table" then return nil end
	return { budgetMs = b.budgetMs, steps = b.steps }
end

local function flightOf(j)
	local st = slice.status(j.job)
	st.method = j.method
	local F = S and S.ts and S.ts.flight
	if F then st.computed, st.frames = F.pb.frames * F.pb.frameDt, F.pb.frames end
	return st
end

-- The job is done: the call's own answer (the unsliced call's, with `flight`), not yet
-- through the wide view or a view from one side.
local function settle(j)
	J = nil
	local r = j.job.result
	if j.post then r = j.post(r) end
	if type(r) ~= "table" then r = json.object() end
	if j.head then
		for k, v in pairs(j.head) do if r[k] == nil then r[k] = v end end
	end
	r.flight = flightOf(j)
	return r
end

local function startJob(method, fn, b, head, post)
	local j = { job = slice.new(method, fn), method = method, head = head, post = post }
	if S then
		j.view, j.frameSide = S:copyView(), S.frameSide
	end
	J = j
	local ok, err = pcall(slice.resume, j.job, budgetArg(b))
	if not ok then J = nil; error(err, 0) end
	if j.job.done then return settle(j) end
	local out = {}
	for k, v in pairs(head or {}) do out[k] = v end
	out.inFlight, out.flight = true, flightOf(j)
	return out
end

local wideOut -- below

-- advance { budgetMs | steps }: the job's next slice. In flight: { inFlight, flight };
-- complete: the call's own answer with flight.done. No job: { idle = true }.
function M.advance(a)
	local j = J
	if not j then return { idle = true } end
	local ok, err = pcall(slice.resume, j.job, budgetArg(a or {}))
	if not ok then J = nil; error(err, 0) end
	if not j.job.done then return { inFlight = true, flight = flightOf(j) } end
	return wideOut(j.method, settle(j))
end

-- finish: the job to its end now (a hidden tab, the app going to the background, a page
-- closing): its answer, as advance's that completes it.
function M.finish()
	local j = J
	if not j then return { idle = true } end
	local ok, err = pcall(slice.resume, j.job, "all")
	if not ok then J = nil; error(err, 0) end
	return wideOut(j.method, settle(j))
end

-- flight: the job's figures without running it ({ inFlight, flight } or { idle }).
function M.flight()
	if not J then return { idle = true } end
	return { inFlight = true, flight = flightOf(J) }
end

-- The wide view (session/wide.lua): while it is on, the calls that hand JS a
-- camera hand it the wide one, and what is in Team B's view frame comes out
-- in the world frame. It belongs to this Lua state, not to a session: a new
-- match or a restore keeps it.
local wideBox, wideCam = nil, nil
local WIDE = { view = true, aim = true, frame = true, showAt = true, apply = true, recording = true,
	showAim = true, setTarget = true, nudgeTarget = true, setStance = true, stepArc = true, setArc = true,
	stepSide = true, setTilt = true, setSpin = true, freshPlan = true, setLevel = true, setDrill = true, reset = true, setSurface = true,
	applyFrom = true, -- (1.5.0) as apply: its recording and need
	new = true, restore = true, replayLoad = true, replayStep = true, replayBack = true, replayRewind = true }

-- { box = { left, top, right, bottom } } turns it on (frame px; kind "side"
-- or "end" to choose the framing, else by the box's shape), {} turns it off.
-- Returns { camera, kind, farPx } (farPx: the smallest base kubb's height in
-- frame px) or {}.
function M.setWide(a)
	if a and a.box then
		local b = a.box
		wideBox = { left = b.left + 0, top = b.top + 0, right = b.right + 0, bottom = b.bottom + 0 }
		wideCam = wide.camera(wideBox, a.kind)
		return { camera = wideCam, kind = wideCam.kind, farPx = wide.smallest(wideCam) }
	end
	wideBox, wideCam = nil, nil
	return json.object()
end

-- A view from one side (1.4.0; session/wide "a view from one side", docs/SESSION.md): while
-- it is on (and the wide view is off: the wide view wins), every output comes in that
-- side's frame, and the other side's throws, inkast and raises come with a camera at the
-- viewer's end. It belongs to this Lua state, as the wide view does. View only.
local viewSide, viewBox = nil, nil
-- (1.13.2) the camera the other side's throws are watched through (session/watch.lua):
-- "tv", "near", "side" or "target"; nil, the end camera
local viewWatch = nil
local VIEW = { need = true, cpuPlay = true }
for k in pairs(WIDE) do VIEW[k] = true end

-- setView { side = "A" | "B", box?, watch? } turns it on (box: the frame px the end camera
-- is fitted to; absent, camera.tune["end"].box; watch (1.13.2): "tv", "near", "side" or
-- "target", the camera the other side's throws are watched through, session/watch.lua;
-- absent, the end camera); {} (or no side) turns it off. Returns { side, box, watch? } or {}.
function M.setView(a)
	if a and (a.side == "A" or a.side == "B") then
		viewSide = a.side
		local b = a.box
		viewBox = b and { left = b.left + 0, top = b.top + 0, right = b.right + 0, bottom = b.bottom + 0 } or nil
		viewWatch = tw.web.watch.MODES[a.watch] and a.watch or nil
	else
		viewSide, viewBox, viewWatch = nil, nil, nil
	end
	session.viewSide, session.viewBox = viewSide, viewBox
	if not viewSide then return json.object() end
	return { side = viewSide, box = viewBox or tw.camera.tune["end"].box, watch = viewWatch }
end

-- The end camera for the last recording when it is the other side's: fitted once per
-- recording to the whole throw (where it was thrown from, its flight, where it landed and
-- came to rest), then at t (1.4.1) turned toward the projectile as a person watching it
-- would (camera.endFollow; at t = 0 it is the fitted one, which a client that keeps one
-- camera for the whole recording, under Reduce Motion, may hold).
local recCam = { rec = nil, cam = nil }
local FLIGHT_SAMPLES = 16
local recordingFollow
local function recordingCam(at)
	local rec = S.recording
	if recCam.rec == rec and recCam.side == viewSide and recCam.box == viewBox and recCam.watch == viewWatch then
		return recordingFollow(at)
	end
	local t = wide.T(S.recSide, viewSide)
	local tr = wide.recording(t, rec)
	if tr and tr.launch and tr.launch.x and t == "B" then
		local l = {}
		for k, v in pairs(tr.launch) do l[k] = v end
		l.x, l.y = tw.frame.point("B", l.x, l.y)
		local c = {}
		for k, v in pairs(tr) do c[k] = v end
		c.launch = l
		tr = c
	end
	-- the projectile's path, in the viewer's frame
	local path = {}
	local _, _, _, dur = tw.web.throw.projectileAt(S.ts, 0)
	if dur then
		for i = 0, FLIGHT_SAMPLES do
			local x, y, z = tw.web.throw.projectileAt(S.ts, dur * i / FLIGHT_SAMPLES)
			if t == "B" then x, y = tw.frame.point("B", x, y) end
			-- only what is over or near the pitch, and nothing behind the viewer's eyes
			-- (camera.tune["end"].nearY)
			if x and math.abs(x) < 3.5 and y < 9 then
				path[#path + 1] = { x, math.max(tw.camera.tune["end"].nearY, y), z }
			end
		end
	end
	recCam.rec, recCam.side, recCam.box, recCam.turn = rec, viewSide, viewBox, t
	recCam.watch = viewWatch
	recCam.cam = wide.endCamera(viewBox, nil, tr, path)
	-- (1.13.2) the watch camera's track: the projectile in the viewer's frame, sampled once
	-- (none for the throw to go, whose two batons keep the end camera)
	recCam.tr, recCam.track = tr, nil
	if viewWatch and rec and rec.kind ~= "togo" and dur then
		recCam.track = tw.web.watch.track(function(at2)
			local x, y, z = tw.web.throw.projectileAt(S.ts, at2)
			if x and t == "B" then x, y = tw.frame.point("B", x, y) end
			return x, y, z
		end, dur)
	end
	return recordingFollow(at)
end

-- recCam's camera at t s: the watch camera (1.13.2) when one is chosen and the recording
-- has a track, else the end camera turned toward the projectile (camera.endFollow)
recordingFollow = function(at)
	if recCam.track then
		local c = tw.web.watch.camera(nil, viewWatch, recCam.tr, recCam.track, at or 0,
			viewBox or tw.camera.tune["end"].box, S.recording)
		if c then return c end
	end
	local x, y, z = tw.web.throw.projectileAt(S.ts, at or 0)
	if x and recCam.turn == "B" then x, y = tw.frame.point("B", x, y) end
	return tw.camera.endFollow(nil, recCam.cam, at or 0, x, y, z)
end

-- (1.7.0) a sliced throw in flight seen from the other end: the end camera fitted once,
-- to where it was thrown from and the flight's planned landing (the whole recording is
-- not there yet), then turned toward the projectile as recordingFollow does
local flightCam
do
	local fc = { flight = nil }
	flightCam = function(at)
		local F = S.ts.flight
		if fc.flight ~= F or fc.side ~= viewSide or fc.box ~= viewBox then
			local lx, ly = tw.frame.point("B", F.launchX, F.launchY)
			local ex, ey = tw.frame.point("B", F.fl.lx, F.fl.ly)
			fc.flight, fc.side, fc.box = F, viewSide, viewBox
			fc.cam = wide.endCamera(viewBox, nil, { launch = { x = lx, y = ly }, result = { landX = ex, landY = ey } }, {})
		end
		local x, y, z = tw.web.throw.projectileAt(S.ts, at or 0)
		if x then x, y = tw.frame.point("B", x, y) end
		return tw.camera.endFollow(nil, fc.cam, at or 0, x, y, z)
	end
end

-- A saved view stays in its original pitch frame even when the job changes sides.
local function frameSide(method)
	if J and method == "view" then return J.frameSide end
	return S.frameSide
end

local viewOut
function viewOut(method, r)
	if wideCam or not viewSide or not S or not VIEW[method] or type(r) ~= "table" then return r end
	if method == "showAt" then
		if wide.T(S.recSide, viewSide) == "B" and r.items then
			r.items = wide.items("B", r.items)
			if r.provisional then r.camera = flightCam(r.t)
			elseif S.recording then r.camera = recordingCam(r.t) end
		end
		r.view = viewSide
		return r
	end
	if method == "recording" then return (r.timeline and wide.recording(wide.T(S.recSide, viewSide), r)) or r end
	if method == "need" then return wide.needTo(r, viewSide, viewBox) end
	if method == "cpuPlay" then
		-- each step's recording is in its thrower's frame (step.side)
		for _, st in ipairs(r.steps or {}) do
			if st.recording then st.recording = wide.recording(wide.T(st.side, viewSide), st.recording) end
		end
		if type(r.need) == "table" then r.need = wide.needTo(r.need, viewSide, viewBox) end
		if type(r.view) == "table" then r.view = viewOut("view", r.view) end
		return r
	end
	local cams = { box = viewBox, aim = function(aimT) return wide.endCamera(viewBox, aimT) end }
	return wide.toSide(r, viewSide, frameSide(method), S.recSide, cams)
end

function wideOut(method, r)
	if viewSide and not wideCam then return viewOut(method, r) end
	if method == "cpuPlay" and wideCam and S and type(r) == "table" then
		-- (1.4.0) as viewOut's: each step's recording from its thrower's frame (step.side)
		-- to the world's, and the view and need as `view` and `need` give them
		for _, st in ipairs(r.steps or {}) do
			if st.recording and st.recording.timeline then st.recording = wide.recording(st.side, st.recording) end
		end
		if type(r.view) == "table" then r.view = wide.out(r.view, wideCam, S.frameSide, S.recSide) end
		if type(r.need) == "table" then r.need = wide.out({ need = r.need }, wideCam, S.frameSide, S.recSide).need end
		return r
	end
	if not wideCam or not S or not WIDE[method] or type(r) ~= "table" then return r end
	if method == "showAt" then return wide.out(r, wideCam, S.recSide, S.recSide) end
	if method == "recording" then
		return (r.timeline and wide.recording(S.recSide, r)) or r
	end
	return wide.out(r, wideCam, frameSide(method), S.recSide)
end

-- ---------- scenes (core/scenes, since 0.14) ----------
-- scenes: the catalogue, no session needed: { default, scenes = [{ id, name, group, surfaces,
-- surface, sets, set, dark, ring, mono, choices }], surfaces = [{ id, name }], sets =
-- [{ id, name }] } (every surface the engine plays and every set it takes, in order).
function M.scenes()
	local out = {}
	for i, e in ipairs(tw.scenes.list) do
		local sf, st = {}, {}
		for j, k in ipairs(e.surfaces) do sf[j] = k end
		for j, k in ipairs(e.sets) do st[j] = k end
		out[i] = { id = e.id, name = e.name, group = e.group, surfaces = sf, surface = e.surface, sets = st, set = e.set,
			dark = e.dark, ring = e.ring, mono = e.mono, still = e.still, choices = tw.scenes.choices(e.id) }
	end
	local surfaces, sets = {}, {}
	for i, k in ipairs(tw.scenes.SURFACES) do surfaces[i] = { id = k, name = tw.scenes.surfaceName[k] } end
	for i, k in ipairs(tw.scenes.SETS) do sets[i] = { id = k, name = tw.scenes.setName[k] } end
	return { default = tw.scenes.DEFAULT, scenes = out, surfaces = surfaces, sets = sets }
end

-- setImpacts { on }: while on, each recording's timeline carries `impacts`, where the
-- pieces met the ground hard (session/throw, docs/SESSION.md "Ground impacts"). It
-- belongs to this Lua state, like the wide view; off (the default), nothing is gathered.
-- Returns { on }.
function M.setImpacts(a)
	tw.web.throw.impacts = (a and a.on) and true or false
	return { on = tw.web.throw.impacts }
end

-- ---------- the host, at start-up ----------
-- engineVersion: { version } (version.lua). useTune { name }: the host's tune
-- (tune/<name>.lua), once per Lua state, before the first new or restore; returns
-- { tune }. setClient { label }: the client label written into game files ("web
-- 0.4.2"; default "kubb-engine <version>") and, since 0.7.2, optionally { location }: the
-- game file's Location line ("throwingwood.com"; absent: "Playdate", as before: each call
-- sets both). Returns { client, location }: since 0.7.4 `location` is always the line
-- the files will carry, "Playdate" when none was given (before, it was left out).
-- Since 1.5.0 also { name, match, snapshotVersion, features }: the engine's name, the
-- major.minor its matches are pinned to (what a snapshot names), the snapshot's version and
-- what this engine offers a shared match (docs/SESSION.md "A shared match you do not have
-- to trust"): a client feature-detects by them, never by comparing versions.
M.FEATURES = { "applyFrom", "rebuild", "togoBlind", "reasons", "snapshotEngine", "slices", "ground", "snapshotTransfer" }
function M.engineVersion()
	return { version = tw.engine.version, name = tw.engine.name, match = session.matchEngine,
		snapshotVersion = session.snapshotVersion, features = { table.unpack(M.FEATURES) } }
end
function M.useTune(a) return { tune = session.useTune(a and a.name) } end
function M.setClient(a)
	local out = { client = session.setClient(a and a.label) }
	out.location = session.setLocation(a and a.location) or tw.notation.location
	return out
end

-- new: a match or practice as a client sets it up; a scene named decides the surface
-- and the set (session.sceneOptions, since 0.14)
-- (1.4.2) the replay's lock is lifted only once the new session is made: a new that fails
-- leaves a loaded replay read only
function M.new(a) local s = session.new(session.sceneOptions(a or {})); R = nil; S = s; J = nil; return S:view() end
-- restore's argument is the snapshot text itself, or since 0.13.4 { snap, names } with
-- names = "check": the snapshot refused (nothing changes) when a name in it is not one
-- the engine allows (session/namecheck). A snapshot has `v`, the wrapper does not.
-- Since 1.5.0 { snap, names?, strict? }: strict = true also refuses a top-level field the
-- engine never writes (session/shape); every restore holds the snapshot's shape and engine.
function M.restore(text, raw)
	local d = json.decode(raw)
	local opts = nil
	if type(d) == "table" and d.v == nil and d.snap ~= nil then
		opts = { names = d.names, strict = d.strict == true }
		d = d.snap
	end
	local s = session.restore(d, nil, opts)
	R = nil
	S = s
	J = nil
	return S:view()
end
function M.restorePractice(a) local s = session.restorePractice(a.checkpoint); R = nil; S = s; J = nil; return S:view() end
-- (1.7.0) while a job is in flight, need and view say so (inFlight): they answer the match
-- as it was before the job's first throw
local function flagged(r)
	if not J or type(r) ~= "table" then return r end
	local o = {}
	for k, v in pairs(r) do o[k] = v end
	o.inFlight = true
	return o
end
-- The view in the thrower's frame even while the wide view is on: what a report
-- records, so tools/reports.mjs can compare it with a replay (not in WIDE).
function M.frameView()
	return J and J.view or need():view()
end
function M.view() return flagged(M.frameView()) end
function M.need() return flagged(J and J.view and J.view.need or need():need()) end
function M.aim() local s = need(); return { aim = s:aimView(), camera = s.ts.aimCam } end
-- frame { ..., slice? }: with slice, a release returns { event, action, dial, inFlight,
-- flight } at once and the rest (recording, need, camera, aim) comes from advance
function M.frame(a)
	local out = need():frame(a or {})
	if type(out) == "table" and out.later then
		local later = out.later
		out.later = nil
		return startJob("frame", later, a.slice, out)
	end
	return out
end
function M.showAt(a)
	local s = need()
	if J and not (s.ts and s.ts.flight) then
		-- (1.7.0) a job between throws or in a throw not shown here (a baton to go's, a
		-- rebuild's): nothing to draw yet
		return { pending = true, provisional = true, held = true, done = false, t = 0, computed = 0 }
	end
	return s:showAt(a and a.t or 0) or json.object()
end
function M.setTarget(a) return need():setTarget(a.x, a.y, a.snap) end
function M.nudgeTarget(a) return need():nudgeTarget(a.dx, a.dy) end
function M.setStance(a) return need():setStance(a and a.x, a and a.y) end
function M.stepArc(a) return need():stepArc(a and a.step) end
function M.setArc(a) return need():setArc(a.deg) end
function M.stepSide(a) return need():stepSide(a and a.step) end
function M.setTilt(a) return need():setTilt(a and a.deg) end
function M.setSpin(a) return need():setSpin(a and a.spin) end
function M.freshPlan() return need():freshPlan() end
function M.setLevel(a) return need():setLevel(a and a.level) end
function M.setDrill(a) return need():setDrill(a and a.on) end
function M.reset() return need():reset() end
function M.setSurface(a) return need():setSurface(a and a.surface) end
function M.setControl(a) return act():setControl(a) end
function M.aimState() return need():aimState() end
function M.showAim(a) return need():showAim(a) or json.object() end
-- apply(action), or (1.7.0) apply { a = action, slice }: the action as a sliced job
function M.apply(a)
	local s = act()
	if type(a) == "table" and a.type == nil and type(a.a) == "table" and a.slice ~= nil then
		local x = a.a
		return startJob("apply", function() return s:apply(x) end, a.slice)
	end
	return s:apply(a)
end
-- ---------- a shared match you do not have to trust (session/trust.lua, 1.5.0) ----------
-- applyFrom { a, from, ctx, check? }: the checked apply: refused (ok = false, refused, why),
-- before anything changes, when member `from` may not send `a` now, and with check = true
-- when a person's throw is not one the dial could make or the computer's throw is not its
-- own. ctx = { host (an id or a list), players? }.
function M.applyFrom(a)
	assert(type(a) == "table", "applyFrom: { a, from, ctx, check }")
	local s = act()
	local o = { from = a.from, ctx = a.ctx, check = a.check == true }
	if a.slice ~= nil then
		-- (1.7.0) the check and the throw as a sliced job
		return startJob("applyFrom", function() return tw.web.trust.apply(s, a.a, o) end, a.slice)
	end
	return tw.web.trust.apply(s, a.a, o)
end
-- rebuild { start | setup, h0?, log, ctx, check?, head?, use? }: the match made again from
-- its start and log under applyFrom's checks (trust.rebuild). use = true makes the rebuilt
-- match this state's session (as restore does: a loaded replay ends), out of step or not.
-- Returns { ok, applied, total, hash, snap, over, outOfStep, refusedAt?, why?, refused?,
-- differsAt?, h0ok, verified? }.
function M.rebuild(a)
	assert(type(a) == "table", "rebuild: { start | setup, log, ctx }")
	local function use(s)
		if a.use == true then
			s:setControl({})
			R = nil
			S = s
		end
	end
	if a.slice ~= nil then
		-- (1.7.0) a sliced rebuild: the match made again a slice at a time, then (use) made
		-- this state's session
		return startJob("rebuild", function()
			local s, out = tw.web.trust.rebuild(a)
			return { s = s, out = out }
		end, a.slice, nil, function(x) use(x.s); return x.out end)
	end
	local s, out = tw.web.trust.rebuild(a)
	if a.use == true then
		s:setControl({})
		R = nil
		S = s
	end
	return out
end
-- reasons: the computer's reasons for the last action when it was the computer's throw
-- ({ kind, play, facts, text, side, seq }); {} when it was a person's.
function M.reasons() return need():reasons() or json.object() end
-- togoSeal { salt }: a blind throw to go's held baton sealed: { ok, action, reveal, need }
function M.togoSeal(a) return act():togoSeal(a and a.salt) end
function M.checkPunish(a) return need():checkPunish(a.x, a.y, a.frame) end
-- Wire-only form for live pitch transfers. Local saves and hashes still use
-- snapshot(). Supplying snap also allows an already captured head to transfer.
function M.snapshotTransfer(a)
	local snap = a and a.snap
	if snap == nil then snap = need():snapshot() end
	return { snap = tw.web.snapshotTransfer.pack(snap) }
end
function M.snapshotExpand(a)
	return { snap = tw.web.snapshotTransfer.expand(a and a.snap) }
end

function M.hash() local text = need():snapshot(); return { hash = session.fnv(text), bytes = #text } end
-- ---------- a replay (session/replay.lua) ----------
-- replayLoad { setup, h0, log } (or { start, ... }; options checkCpu, checkThrows and
-- document: session/replay.lua) sets the match out again from its options; the view,
-- with `replay` = its info. replayStep plays the next action ({ ok, recording?, need,
-- action, standing = { before, after }, replay }); replayBack goes to the start of the previous turn and
-- replayRewind to the start of the match (the view, with `replay`).
local function withInfo(r)
	r.replay = R:info()
	return r
end
function M.replayLoad(a)
	-- made before it replaces anything: a replay that is refused (names = "check", or one
	-- that is not a replay) leaves the session and a replay already loaded as they were
	local r = replay.new(a)
	R = r
	S = R.s
	J = nil
	return withInfo(S:view())
end
local function needReplay()
	assert(R, "no replay: call replayLoad first")
	return R
end
function M.replayStep(a)
	local rp = needReplay()
	if type(a) == "table" and a.slice ~= nil then
		-- (1.7.0) the next action as a sliced job
		return startJob("replayStep", function() return rp:step() end, a.slice, nil,
			function(r) S = R.s; return withInfo(r) end)
	end
	local r = rp:step()
	S = R.s
	return withInfo(r)
end
function M.replayBack()
	needReplay():back()
	S = R.s
	return withInfo(S:view())
end
function M.replayRewind()
	needReplay():rewind()
	S = R.s
	return withInfo(S:view())
end
function M.replayInfo()
	local r = needReplay():info()
	r.held = S.ts.mode == "cpuhold"
	return r
end
function M.replayEnd() R = nil; return json.object() end
-- replayFinish: every action left (no recordings); the info. replayDocument: the finished
-- match's pitch document (replayLoad with document), with the hash at the start and after
-- each action: { document, h0, hashes }.
function M.replayFinish(a)
	local rp = needReplay()
	if type(a) == "table" and a.slice ~= nil then
		-- (1.7.0) every action left as a sliced job
		return startJob("replayFinish", function() return rp:finish() end, a.slice, nil,
			function(r) S = R.s; return r end)
	end
	local r = rp:finish()
	S = R.s
	return r
end
function M.replayDocument()
	local r = needReplay()
	local doc, why = r:document()
	assert(doc, "replayDocument: " .. tostring(why))
	return { document = doc, h0 = r.firstHash, hashes = r.hashes }
end

-- ---------- checking a shared match (session/check.lua) ----------
-- checkThrow(action): could this be the next throw as the match is set up now? { ok, why,
-- computer, levels, level, atLevel }. checkStart { start }: is it a match's first
-- snapshot? { ok, why }. renameStart { start, names = { A = "<name>" }, log? }: { start, ids,
-- log? }: the renamed start, the players' ids old to new, and the log with its thrower
-- actions' ids mapped (session.renameLog), so the renamed match replays to its end.
function M.checkThrow(a) return check.throw(need(), a) end
-- cpuPlay { at?, recordings? } (1.4.0, docs/SESSION.md "The computer's turn, fast"): every
-- computer throw until a person is needed, no frames: { steps, need, view }
function M.cpuPlay(a)
	local s = act()
	a = a or {}
	if a.slice ~= nil then return startJob("cpuPlay", function() return s:cpuPlay(a) end, a.slice) end
	return s:cpuPlay(a)
end
function M.checkStart(a)
	local ok, why = session.startCheck(a and a.start)
	return { ok = ok, why = why }
end
function M.renameStart(a)
	local start = session.renameStart(a.start, a.names)
	local ids = session.renameIds(a.start, start)
	local out = { start = start, ids = ids }
	if a.log ~= nil then out.log = session.renameLog(a.log, ids) end
	return out
end

-- Frozen rest poses in the frame of the reported throw, including pieces
-- picked up for the following turn. Avoid serializing the playback tracks.
function M.reportThrow()
	local s = need()
	local rec = s.recording
	if not rec then return json.object() end
	local items = tw.web.throw.reportItems(rec, s.recordSource)
	return { seq = rec.seq, items = items, result = rec.result, practiceBefore = s.practiceBefore }
end

function M.recording() return need().recording or json.object() end
function M.sheet() return need():sheet() or json.object() end
-- ground (1.8.0; feature "ground"; docs/SESSION.md "The pitch"): what a client draws the
-- session's pitch from, once a match (since 1.10.0 nothing a throw does changes it). a.step: metres
-- between samples (0.1 to 1; 0.25 unless given). Returns { on = false } where the tune keeps
-- the plane (the core's defaults), else { on = true, pitch = core/ground's describe }.
function M.ground(a)
	local s = need()
	local G = s:groundOf()
	if not G then return { on = false } end
	local step = a and tonumber(a.step) or 0.25
	if step < 0.1 then step = 0.1 elseif step > 1 then step = 1 end
	return { on = true, pitch = tw.ground.describe(G, step) }
end

-- wood.piece { kind, set, look, team } -> { kind, size, mesh, paint } (core/wood.lua;
-- kind "stake" since 1.13.8, painted from the scene `look` names);
-- wood.sets {} -> { sets = { id = { bands, head, detail, ... } }, order = { id, ... },
-- names = { id = name } } (order and names, every set with classic, since 1.13.8);
-- wood.field { advantageY, kidY } -> core/field.describe (1.13.8): the pitch's lines and stakes;
-- wood.palette { scene } -> { scene, palette = { ground, wood, stake, ink, ... } } (1.13.7,
-- core/palette.lua; an id the catalogue does not have is Park's), and with no scene
-- -> { scenes = { id = palette } }.
local function woodCall(name, arg)
	local a = (arg and arg ~= "") and json.decode(arg) or {}
	if name == "piece" then
		local kind = a.kind
		if kind ~= "kubb" and kind ~= "king" and kind ~= "baton" and kind ~= "stake" then
			error("wood.piece: kind must be kubb, king, baton or stake", 0)
		end
		return json.encode(tw.wood.piece(kind, a.set, a.look, a.team))
	elseif name == "sets" then
		return json.encode { sets = json.object(tw.wood.sets), order = tw.scenes.SETS,
			names = json.object(tw.scenes.setName) }
	elseif name == "field" then
		local adv, kid = tonumber(a.advantageY), tonumber(a.kidY)
		return json.encode(tw.field.describe { advantageY = adv, kidY = kid })
	elseif name == "palette" then
		if a.scene == nil then return json.encode { scenes = json.object(tw.palette.scenes) } end
		local id = tw.palette.scenes[a.scene] and a.scene or "day"
		return json.encode { scene = id, palette = tw.palette.of(id) }
	end
	error("unknown call wood." .. tostring(name), 0)
end

local function call(method, arg)
	-- (1.7.0) a job in flight: only the calls it allows (IN_FLIGHT_OK); an action is
	-- refused as an action, anything else (snapshot and hash among them) with an error
	if J and type(method) == "string" and not IN_FLIGHT_OK[method]
		and not (method:find("^pitch%.") or method:find("^room%.") or method:find("^names%.")
			or method:find("^neighbours%.") or method:find("^record%.") or method:find("^wood%.")) then
		if IN_FLIGHT_REFUSED[method] then
			return json.encode { ok = false, inFlight = true, why = inFlightWhy(), need = J.view and J.view.need }
		end
		error(inFlightWhy(), 0)
	end
	if method == "snapshot" then return need():snapshot() end
	-- the pitch's pure calls (pitch/api.lua, docs/PITCH.md): "pitch.<name>", or
	-- "room.<name>", the old spelling, which a bridge that also drives older engines uses
	if type(method) == "string" then
		if method:sub(1, 6) == "pitch." then return tw.shared.api.call(method:sub(7), arg, "pitch") end
		if method:sub(1, 5) == "room." then return tw.shared.api.call(method:sub(6), arg, "room") end
		-- generated names (session/names.lua, docs/SESSION.md "Names"): no session needed
		if method:sub(1, 6) == "names." then return tw.web.names.call(method:sub(7), arg) end
		-- the neighbouring pitches (session/neighbours.lua): their own state, no session
		if method:sub(1, 11) == "neighbours." then return tw.web.neighbours.call(method:sub(12), arg) end
		-- record mode (session/record.lua, docs/RECORD.md): its own game, no session
		if method:sub(1, 7) == "record." then return tw.web.record.call(method:sub(8), arg) end
		-- the pieces as 3D models (core/wood.lua, docs/SESSION.md "Wood"): no session needed
		if method:sub(1, 5) == "wood." then return woodCall(method:sub(6), arg) end
	end
	local f = M[method]
	if not f then error("unknown call " .. tostring(method), 0) end
	local a = nil
	if method == "restore" then return json.encode(wideOut(method, f(nil, arg))) end
	if arg and arg ~= "" then a = json.decode(arg) end
	local r = wideOut(method, f(a))
	if r == nil then r = json.object() end
	return json.encode(r)
end

function kubbCall(method, arg)
	local ok, r = pcall(call, method, arg)
	if ok then return r end
	return json.encode { error = tostring(r) }
end

api.call = call
tw.web.api = api
