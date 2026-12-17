-- Assemble the public recording from a completed playback. Pose conversion and
-- event ordering also serve the provisional view and the two opening batons.
import "core/world"
import "core/pitch"
import "core/playback"
import "core/burstpick"
import "core/throwplan"
import "session/json"
import "session/slice"

local recording = {}
local phys, pitch, playback, burstpick = tw.world, tw.pitch, tw.playback, tw.burstpick
local plan, slice = tw.plan, tw.web.slice
local max, floor = math.max, math.floor

local function scaledInt(v, k)
	return floor(v * k + 0.5)
end

-- The renderer's item for a piece (DESIGN 4.1): id, kind, pose, team.
local function teamOf(id, kind)
	if kind ~= "kubb" then return nil end
	local c = id:match("^([ab])%d")
	if c then return c:upper() end
	if id:match("^d%d") then return "A" end
	return nil
end
recording.teamOf = teamOf

local function itemOut(id, kind, x, y, z, qw, qx, qy, qz, toppled)
	return { id = id, kind = kind, x = x, y = y, z = z, qw = qw, qx = qx, qy = qy, qz = qz,
		team = teamOf(id, kind), toppled = toppled or false }
end
recording.itemOut = itemOut

-- The six stakes (static posts) as renderer items.
local function stakeItems(out)
	local h = phys.tune.stakeHeight
	for i, st in ipairs(pitch.stakes) do
		out[#out + 1] = itemOut("stake" .. i, "stake", st.x, st.y, h / 2, 1, 0, 0, 0)
	end
	return out
end

recording.scaledInt, recording.stakeItems = scaledInt, stakeItems

local function anchorOf(w, pb, wt, piece)
	local fh = w.firstHit
	if fh and fh.with == piece.id then return { x = fh.x, y = fh.y, z = fh.z } end
	local x, y, z = playback.poseAt(pb, piece.index, burstpick.hitTime(piece))
	return { x = x, y = y, z = z + wt.burstLift }
end

-- The bursts of a throw on world w (render/burst with the throw known as far as w has run):
-- the first as the picture reaches the first falling piece's impact, then the king's if
-- the king falls later. done: the throw is over (a burst on a piece left standing is
-- taken back); before that (a sliced throw's flight, 1.7.0) a piece is taken back once it
-- has gone to sleep standing, as the Playdate does.
function recording.burstsOf(w, pb, how, done)
	local wt = tw.web.tune.throw
	-- each with its anchor; takenBack when the piece struck was left standing after all
	local bursts = {}
	if how == "baton" then
		local kind, a, b2, sure, sure2 = burstpick.pick(w, math.huge)
		if kind then
			-- the first burst: what the picture shows at the earliest impact
			local first = a
			for i = 1, w.n do
				local bd = w.bodies[i]
				if burstpick.falling(bd, w) and burstpick.hitTime(bd) < burstpick.hitTime(first) then first = bd end
			end
			local k1, a1, s1, sure1, sure21 = burstpick.pick(w, burstpick.hitTime(first))
			local function entry(k, p, second, sr, sr2)
				local e = { kind = k, id = p.id, start = burstpick.hitTime(p), anchor = anchorOf(w, pb, wt, p),
					sure = sr and true or false,
					takenBack = (not sr) and burstpick.stoodUp(p, done) or false }
				if second then
					e.second = { id = second.id, start = burstpick.hitTime(second), anchor = anchorOf(w, pb, wt, second),
						takenBack = (not sr2) and burstpick.stoodUp(second, done) or false }
				end
				return e
			end
			if k1 then bursts[1] = entry(k1, a1, s1, sure1, sure21) end
			if kind == "king" and (not k1 or k1 ~= "king") then bursts[#bursts + 1] = entry(kind, a, b2, sure, sure2) end
		end
	end
	return bursts
end

function recording.make(pb, how, info, launch, landing, result, events, marker)
	local w, wt = pb.w, tw.web.tune.throw
	local b = w.projectile
	-- the recording's bodies: every body that moved, from its first moving frame
	local K = 10 ^ wt.poseDecimals
	local bodies, items0 = {}, {}
	for i = 1, w.n do
		local bd = w.bodies[i]
		local r = pb.rec[i]
		if not bd.static then
			items0[#items0 + 1] = itemOut(bd.id, bd.kind, r.x, r.y, r.z, r.qw, r.qx, r.qy, r.qz, bd.wasToppled)
		end
		if r.start >= 0 then
			slice.point()
			local d, parts = r.data, {}
			for j = 1, #d do parts[j] = scaledInt(d[j], K) end
			bodies[#bodies + 1] = {
				id = bd.id, kind = bd.kind, team = teamOf(bd.id, bd.kind), start = r.start,
				frames = #d // 7,
				poses = tw.web.json.raw("[" .. table.concat(parts, ",") .. "]"),
				touchT = bd.touchT, toppleT = bd.toppleT,
				thrown = bd == w.projectile,
			}
		end
	end
	stakeItems(items0)

	-- the timeline: the hit, the knocks, the burst, the slow motion
	local function point(p)
		if not p then return nil end
		return { t = p.t, x = p.x, y = p.y, z = p.z, with = p.with }
	end
	local touches = {}
	local buf = {}
	local n = burstpick.touches(w, -1, math.huge, buf)
	for i = 1, n do touches[i] = { id = buf[i].id, kind = buf[i].kind, t = buf[i].touchT } end
	table.sort(touches, function(a, c) if a.t ~= c.t then return a.t < c.t end return a.id < c.id end)

	local bursts = recording.burstsOf(w, pb, how, true)
	local hitAt = w.firstHit and w.firstHit.t or nil
	local slow = nil
	if hitAt then
		local k = playback.slow
		slow = { hit = hitAt, from = max(0, hitAt - k.lead), full = hitAt + k.hold, to = hitAt + k.hold + k.ease,
			rate = k.rate }
	end
	local verdicts = nil
	if info.verdicts then
		-- side (PULLED LEFT, STRAIGHT, PULLED RIGHT) only when the throw
		-- recorded one: a match saved before the nerves has no sideV
		local pw, rl, sd = plan.verdictText(info.verdicts, not info.scripted)
		local sideV = info.verdicts.sideV
		verdicts = { power = pw, release = rl, steady = sd, powerV = info.verdicts.powerV,
			releaseV = info.verdicts.releaseV, sideV = sideV, side = sideV and plan.sideText(sideV) or nil }
	end
	result.verdicts = verdicts
	events.firstContact, events.firstHit = point(w.firstContact), point(w.firstHit)
	events.touches, events.bursts, events.slow = touches, bursts, slow
	return {
		frameDt = wt.frameDt, frames = pb.frames, duration = pb.frames * wt.frameDt,
		poseScale = K,
		projectile = { id = b.id, kind = b.kind, how = how },
		items = items0, bodies = bodies, launch = launch, landing = landing,
		result = result, timeline = events, marker = marker,
	}, bursts, hitAt
end

tw.web.recording = recording
