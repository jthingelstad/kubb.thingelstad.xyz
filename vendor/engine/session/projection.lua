-- Camera settings live for the lifetime of the host. The API supplies the current
-- session and job for each result, including when a restore replaces the session.
import "session/session"
import "session/wide"
import "session/watch"
local json, session, wide = tw.web.json, tw.web.session, tw.web.wide
local projection = {}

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
function projection.setWide(a)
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
local VIEW = { need = true, setControl = true, cpuPlay = true }
for k in pairs(WIDE) do VIEW[k] = true end

-- setView { side = "A" | "B", box?, watch? } turns it on (box: the frame px the end camera
-- is fitted to; absent, camera.tune["end"].box; watch (1.13.2): "tv", "near", "side" or
-- "target", the camera the other side's throws are watched through, session/watch.lua;
-- absent, the end camera); {} (or no side) turns it off. Returns { side, box, watch? } or {}.
function projection.setView(a)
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
local function recordingCam(S, at)
	local rec = S.recording
	if recCam.rec == rec and recCam.side == viewSide and recCam.box == viewBox and recCam.watch == viewWatch then
		return recordingFollow(S, at)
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
	return recordingFollow(S, at)
end

-- recCam's camera at t s: the watch camera (1.13.2) when one is chosen and the recording
-- has a track, else the end camera turned toward the projectile (camera.endFollow)
recordingFollow = function(S, at)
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
	flightCam = function(S, at)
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
local function frameSide(S, J, method)
	if J and method == "view" then return J.frameSide end
	return S.frameSide
end

local viewOut
function viewOut(S, J, method, r)
	if wideCam or not viewSide or not S or not VIEW[method] or type(r) ~= "table" then return r end
	if method == "showAt" then
		if wide.T(S.recSide, viewSide) == "B" and r.items then
			r.items = wide.items("B", r.items)
			if r.provisional then r.camera = flightCam(S, r.t)
			elseif S.recording then r.camera = recordingCam(S, r.t) end
		end
		r.view = viewSide
		return r
	end
	if method == "recording" then return (r.timeline and wide.recording(wide.T(S.recSide, viewSide), r)) or r end
	if method == "need" or method == "setControl" then return wide.needTo(r, viewSide, viewBox) end
	if method == "cpuPlay" then
		-- each step's recording is in its thrower's frame (step.side)
		for _, st in ipairs(r.steps or {}) do
			if st.recording then st.recording = wide.recording(wide.T(st.side, viewSide), st.recording) end
		end
		if type(r.need) == "table" then r.need = wide.needTo(r.need, viewSide, viewBox) end
		if type(r.view) == "table" then r.view = viewOut(S, J, "view", r.view) end
		return r
	end
	local cams = { box = viewBox, aim = function(aimT) return wide.endCamera(viewBox, aimT) end }
	return wide.toSide(r, viewSide, frameSide(S, J, method), S.recSide, cams)
end

function projection.out(S, J, method, r)
	if viewSide and not wideCam then return viewOut(S, J, method, r) end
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
	if wideCam and (method == "need" or method == "setControl") then
		-- Match the nested need in view(), without adding camera fields to the need.
		return wide.out({ need = r }, wideCam, frameSide(S, J, method), S.recSide).need
	end
	if not wideCam or not S or not WIDE[method] or type(r) ~= "table" then return r end
	if method == "showAt" then return wide.out(r, wideCam, S.recSide, S.recSide) end
	if method == "recording" then
		return (r.timeline and wide.recording(S.recSide, r)) or r
	end
	return wide.out(r, wideCam, frameSide(S, J, method), S.recSide)
end

tw.web.projection = projection
