-- The golden driver (docs/DETERMINISM.md): matches played through the API's one
-- door, kubbCall, as a host would, with the hash after every action. Twelve are
-- computer against computer; the thirteenth (since 0.8.0) has a person's side
-- swinging on the dial at chosen distances, so the corpus covers a player's baton
-- planned under flight.tune.nearM, which the computer never throws. The fourteenth and
-- fifteenth (since 0.12.0) cover raising by side: a person raised automatically against
-- the pro computer, and the beginner computer both sides (the twelve are at club). The
-- twentieth and twenty-first (since 0.17.0) have computer players in teams: a person with
-- a computer partner, and a team of computers at mixed levels. Since 1.5.0, what was added
-- after 1.0 and what 1.5 turns on (m22 to m27): the throw to go (both batons by people, a
-- tie and its rethrow; and against the computer's baton), raising by hand in any order,
-- the computer's turn played on request (cpuPlay) and at a speed (frame's speed), a
-- resignation at once and one pending until the team's turn, a person who throws kubbs
-- near the middle against the pro computer (field.king moves its stance; the driver fails
-- the match if it never does), and a record-mode game (no physics: the hash of the game
-- file after each event). The Kid matches are m18 and m19. Since 1.5.0 a shared match you do
-- not have to trust: m28, a match applied again action by action through applyFrom with the
-- live check and then rebuilt from its log, and m29, the blind throw to go (commit, then
-- reveal); and every throw and baton to go of every match is held to the live check as it
-- is applied (`checking`, below), so the corpus proves the check takes honest play. Pure
-- Lua: tests/golden/golden.mjs runs it under wasmoon (the reference)
-- and tests/golden/native.lua under desktop Lua.
--
-- golden.matches(): the matches, seeded across surfaces, wind and the first team.
-- golden.play(match): { name, opts, start = hash, actions = { { type, hash }, ... },
-- winner, turns }.
import "core/tw"
import "session/api"
import "session/json"

local json = tw.web.json

local golden = {}

local function call(method, a)
	local text = kubbCall(method, a == nil and "" or json.encode(a))
	local r = json.decode(text)
	if type(r) == "table" and r.error then error(method .. ": " .. r.error, 2) end
	return r
end

local SURFACES = { "grass", "sand", "snow" }
local WINDS = { "off", "light", "strong" }
local START = { year = 2026, month = 11, day = 17, hour = 12, min = 0 }

-- Twelve matches: every surface with every wind, the first team alternating, and two
-- more seeds. maxTurns keeps each short enough for CI (the side to throw at that
-- turn resigns, which is an action too).
function golden.matches()
	local out = {}
	for i = 1, 12 do
		local opts = {
			mode = "match", cpu = "both", seed = 1000 + i,
			surface = SURFACES[(i - 1) % 3 + 1], wind = WINDS[((i - 1) // 3) % 3 + 1],
			first = (i % 2 == 1) and "A" or "B", start = START, maxTurns = 6,
		}
		out[i] = { name = string.format("m%02d-%s-%s-%s", i, opts.surface, opts.wind, opts.first), opts = opts }
	end
	-- Team A a person, B the computer. A's batons at field kubbs are thrown from these
	-- distances in turn (0.35 to 1.9 m under flight.tune.nearM, 2.0 m its edge;
	-- personThrow).
	out[13] = {
		name = "m13-grass-off-A-near",
		opts = {
			mode = "match", cpu = "B", seed = 1013, surface = "grass", wind = "off",
			first = "A", start = START, maxTurns = 10,
		},
		near = { 0.35, 0.75, 1.25, 1.9, 2.0 },
	}
	-- Since 0.12.0, raising by side (core/match.raisePolicy): Team A a person whose kubbs
	-- the engine raises (RAISING: AUTOMATIC, so by the engine's advice, par) against the
	-- computer at pro (which raises par too), throwing as m13's person does. Seed 1027:
	-- each side has kubbs that par stands on another end than apart would ...
	out[14] = {
		name = "m14-grass-off-B-auto-pro",
		opts = {
			mode = "match", cpu = "B", computer = "pro", raising = "auto", seed = 1027,
			surface = "grass", wind = "off", first = "B", start = START, maxTurns = 10,
		},
		near = { 0.35, 0.75, 1.25, 1.9, 2.0 },
	}
	-- ... and the computer at beginner both sides, which stands its kubbs on the first end
	-- the rules list.
	out[15] = {
		name = "m15-sand-off-A-beginner",
		opts = {
			mode = "match", cpu = "both", computer = "beginner", seed = 1015,
			surface = "sand", wind = "off", first = "A", start = START, maxTurns = 6,
		},
	}
	-- Since 0.14.0, the grid (the Techno scene's floor, core/world): chosen as a client
	-- chooses it, by the scene (scene "neon" decides the surface, core/scenes; the surface
	-- is named too, for the person's plan below). The computer both sides in light wind ...
	out[16] = {
		name = "m16-neon-grid-light-A",
		opts = {
			mode = "match", cpu = "both", seed = 1016, scene = "neon", surface = "grid",
			wind = "light", first = "A", start = START, maxTurns = 6,
		},
	}
	-- ... and a person (throwing as m13's does) against the pro computer.
	out[17] = {
		name = "m17-neon-grid-off-B-near-pro",
		opts = {
			mode = "match", cpu = "B", computer = "pro", seed = 1017, scene = "neon", surface = "grid",
			wind = "off", first = "B", start = START, maxTurns = 10,
		},
		near = { 0.35, 0.75, 1.25, 1.9, 2.0 },
	}
	-- Since 0.15.0, the Kid rules (core/rules rules.kid): the Kid computer makes a Kid match,
	-- chosen as a client chooses it. A person (throwing as m13's does, on the Kid meter)
	-- against the Kid computer ...
	out[18] = {
		name = "m18-grass-off-A-near-kid",
		opts = {
			mode = "match", cpu = "B", computer = "kid", seed = 1018, surface = "grass",
			wind = "off", first = "A", start = START, maxTurns = 10,
		},
		near = { 0.35, 0.75, 1.25, 1.9, 2.0 },
	}
	-- ... and the Kid computer both sides, played to the end (seed 1020: one of its batons
	-- is a helicopter, which counts).
	out[19] = {
		name = "m19-sand-light-B-kid",
		opts = {
			mode = "match", cpu = "both", computer = "kid", seed = 1020, surface = "sand",
			wind = "light", first = "B", start = START, maxTurns = 20,
		},
	}
	-- Since 0.17.0, computer players in teams (docs/SESSION.md "Computer players"): a
	-- person (throwing as m13's does) with a pro computer partner against a team of two
	-- computers at club and beginner, the kubbs raised by hand ...
	out[20] = {
		name = "m20-grass-off-A-near-partner",
		opts = {
			mode = "match", seed = 1021, surface = "grass", wind = "off", first = "A", start = START,
			maxTurns = 10, raising = "hand",
			teams = {
				A = { name = "Birch Batons", players = { { name = "Mighty Maple" }, { cpu = true, level = "pro" } } },
				B = { players = { { cpu = true, level = "club" }, { cpu = true, level = "beginner" } } },
			},
		},
		near = { 0.35, 0.75, 1.25, 1.9, 2.0 },
	}
	-- ... and a team of computers at mixed levels, two club and one pro, against three at
	-- club, in light wind on sand.
	out[21] = {
		name = "m21-sand-light-B-mixed-levels",
		opts = {
			mode = "match", seed = 1022, surface = "sand", wind = "light", first = "B", start = START,
			maxTurns = 8,
			teams = {
				A = { players = { { cpu = true, level = "club" }, { cpu = true, level = "club" }, { cpu = true, level = "pro" } } },
				B = { players = { { cpu = true, level = "club" }, { cpu = true, level = "club" }, { cpu = true, level = "club" } } },
			},
		},
	}
	-- Since 1.5.0. The throw to go (1.4.0) between two people, then a short match on the
	-- dial. Round 1: both batons from the same swing, so the two come to rest the same
	-- distance from the king (each on its own world) and it is a tie, thrown again; round 2:
	-- A's swing a band longer. (1.8.0: on Techno's floor, flat and the same everywhere: on a
	-- pitch of grass each side's baton meets its own ground, and the same swing is no tie)
	out[22] = {
		name = "m22-grid-off-togo-tie",
		opts = {
			mode = "match", seed = 1030, surface = "grid", scene = "neon", wind = "off", start = START, maxTurns = 4,
			togo = true,
			teams = { A = { name = "Oak", players = { "Ash" } }, B = { name = "Elm", players = { "Rowan" } } },
		},
		person = true, togoTie = true,
	}
	-- ... the throw to go against the pro computer, whose baton the engine makes, then the
	-- person raising its kubbs by hand in any order (the last lying kubb on its last end
	-- first) and the computer's turns played on request (cpuPlay: every step's hash).
	out[23] = {
		name = "m23-sand-light-togo-cpuplay-anyorder",
		opts = {
			mode = "match", cpu = "B", computer = "pro", seed = 1031, surface = "sand", wind = "light",
			start = START, maxTurns = 8, togo = true, raising = "hand",
		},
		person = true, anyOrder = true, cpuPlay = true,
	}
	-- The computer both sides watched at four times the speed (frame's speed: the same throws
	-- in fewer frames), and Team A resigning at once on its own turn 3.
	out[24] = {
		name = "m24-snow-off-B-speed-resign",
		opts = {
			mode = "match", cpu = "both", computer = "pro", seed = 1032, surface = "snow", wind = "off",
			first = "B", start = START, maxTurns = 12,
		},
		speed = 4, resign = { turn = 3, side = "A", now = true },
	}
	-- A resignation sent while the other team throws, pending until the resigning team's
	-- own turn (need.resignPending), the computer at club both sides.
	out[25] = {
		name = "m25-grass-light-A-resign-pending",
		opts = {
			mode = "match", cpu = "both", seed = 1033, surface = "grass", wind = "light",
			first = "A", start = START, maxTurns = 12,
		},
		resign = { turn = 4, side = "B" },
	}
	-- field.king (1.5.0): a person who throws kubbs near the middle of the computer's half,
	-- close in front of the king, and throws its batons wide of everything, against the pro
	-- computer, which throws first. The kubbs left standing are in the computer's own half,
	-- and its line at the person's base kubbs runs past them and the king.
	out[26] = {
		name = "m26-grass-off-B-field-king",
		opts = {
			mode = "match", cpu = "B", computer = "pro", seed = 1034, surface = "grass", wind = "off",
			first = "B", start = START, maxTurns = 8,
		},
		person = true, middleKubbs = true, wideBatons = true, wantPlay = "field.king",
	}
	-- Record mode (1.1.0, docs/RECORD.md): a real game scored throw by throw, which uses no
	-- physics. The hash after each event is the game file's (session.fnv of its text).
	out[27] = { name = "m27-record-game", record = true }
	-- Since 1.5.0, a shared match you do not have to trust (session/trust.lua): a person
	-- against the club computer played once as its actor, then every action of its log
	-- applied again through applyFrom with the sender and the live check (the person's
	-- throws held to the dial, the computer's made again), then the match rebuilt from its
	-- setup and log (rebuild, use): its hash is the last action's.
	out[28] = {
		name = "m28-grass-light-A-checked-rebuilt",
		opts = {
			mode = "match", cpu = "B", seed = 1036, surface = "grass", wind = "light", first = "A", start = START,
			maxTurns = 6, teams = { A = { name = "Oak", players = { { name = "Ash", key = "memberAsh28" } } } },
		},
		checked = true,
	}
	-- ... and the blind throw to go between two people (commit, then reveal: togoSeal,
	-- togoCommit, togoReveal), then a short match on the dial.
	out[29] = {
		name = "m29-sand-off-togo-blind",
		opts = {
			mode = "match", seed = 1037, surface = "sand", wind = "off", start = START, maxTurns = 3,
			togo = true, togoBlind = true,
			teams = { A = { name = "Oak", players = { { name = "Ash", key = "memberAsh29" } } },
				B = { name = "Elm", players = { { name = "Rowan", key = "memberRow29" } } } },
		},
		blind = true,
	}
	local pitches = {
		{ scene = "court", surface = "acrylic", set = "classic", seed = 1038 },
		{ scene = "mars", surface = "regolith", set = "nasa", seed = 1039 },
		{ scene = "night", surface = "grass", set = "classic", seed = 77 },
		-- Seed 86 crosses the trail on its first throw.
		{ scene = "beach", surface = "sand", set = "classic", seed = 86 },
		-- Both ends of an explicitly windy Beach match share a fixed coast.
		{ scene = "beach", surface = "sand", set = "classic", seed = 517, wind = "strong" },
	}
	for i, pitch in ipairs(pitches) do
		out[29 + i] = {
			name = "m" .. (29 + i) .. "-" .. pitch.scene,
			opts = { mode = "match", cpu = "both", seed = pitch.seed, scene = pitch.scene,
				surface = pitch.surface, set = pitch.set,
				wind = pitch.wind or "off", first = "A", start = START, maxTurns = 3 },
		}
	end
	return out
end

-- Record mode's game for m27: five turns of the worked example (tests/fixtures/record/
-- games.lua), its positions, a toss out, and Team A's king.
local function P(a, d) return { across = a, depth = d } end
local RECORD_GAME = {
	setup = {
		teams = { A = { name = "Ringers", players = { { name = "Kim" }, { name = "Dana" } } },
			B = { name = "Stakes", players = { { name = "Sam" }, { name = "Lee" } } } },
		first = "A", opening = "2-4-6", surface = "grass", wind = "light", start = START,
	},
	events = {
		{ type = "baton", base = 1, at = { P(1.5, 4) } }, { type = "baton", base = 1, at = { P(4.5, 4) } },
		{ type = "toss", result = "in", at = P(1.2, 2.4) }, { type = "toss", result = "out" },
		{ type = "toss", result = "in", at = P(3.6, 1.1) },
		{ type = "baton", field = 2, at = { P(1.2, 2.4), P(3.6, 1.1) } }, { type = "baton", base = 1, at = { P(0.5, 4) } },
		{ type = "baton", base = 1, at = { P(2.5, 4) } }, { type = "baton" },
		{ type = "toss", result = "in", at = P(0.4, 1.5) }, { type = "toss", result = "in", at = P(2.2, 0.6) },
		{ type = "toss", result = "in", at = P(2.8, 0.9) }, { type = "toss", result = "in", at = P(4.1, 2.2) },
		{ type = "baton", field = 2, at = { P(2.2, 0.6), P(2.8, 0.9) } }, { type = "baton", field = 1, at = { P(0.4, 1.5) } },
		{ type = "baton", field = 1, at = { P(4.1, 2.2) } }, { type = "baton" }, { type = "baton" }, { type = "baton" },
		{ type = "toss", result = "in" }, { type = "toss", result = "in" }, { type = "toss", result = "in" },
		{ type = "toss", result = "in" },
		{ type = "baton", field = 1 }, { type = "baton", field = 1 }, { type = "baton", field = 1 },
		{ type = "baton" }, { type = "baton" }, { type = "baton" },
		{ type = "toss", result = "in" }, { type = "toss", result = "in" }, { type = "toss", result = "in" },
		{ type = "baton", field = 3 }, { type = "baton", base = 2 }, { type = "baton", base = 1 },
		{ type = "baton", base = 2 }, { type = "baton", king = true },
	},
}

-- The arm angles of a swing as a pointer gives them, a frame each: back to `back`
-- degrees, a quick flick forward to `stop`, held there (tests/node/session.test.mjs).
local function swingArms(back, stop)
	local arms, a = { 0, -5 }, -5
	while a > -back do a = math.max(-back, a - 400 / 60); arms[#arms + 1] = a end
	while a < stop do a = math.min(stop, a + 2400 / 60); arms[#arms + 1] = a end
	for _ = 1, 6 do arms[#arms + 1] = stop end
	return arms
end

-- A baton at a field kubb from d metres short of it, as a scripted action: the
-- session clamps a person's circle to markerNear (3.5 m) out and the stance to the
-- advantage line, so a throw this short comes up in play only when a field kubb stands
-- just past that line. The launch is the core's own (plan.solve, plan.launch) for a
-- clean swing `over` bands past the middle of the power band, at the plan's release.
local plan = tw.plan
local function nearAction(match, need, aim, d, over)
	local m = aim.marker
	local px, py = m.x, m.y - d
	local sol = plan.solve({
		projectile = "baton", px = px, py = py, tx = m.x, ty = m.y,
		release = plan.arcFor("baton", d), level = aim.plan.level, surface = match.opts.surface, spin = 0,
		aimZ = plan.aimZFor("kubb"),
	}, {})
	local mid = (sol.powerLo + sol.powerHi) / 2
	local back = mid + over * (sol.powerHi - sol.powerLo)
	local L = plan.launch(sol, { back = back, releaseAngle = sol.release, flickFrac = 1, smoothness = 1,
		shake = 0, pull = 1, how = "stopped" }, { projectile = "baton", tilt = 0, spin = 0, level = aim.plan.level }, {})
	return {
		type = "throw", seq = need.throws, how = "baton",
		launch = { speed = L.speed, loft = L.loft, swivel = L.swivel, tilt = L.tilt or 0, tumble = L.tumble or 0,
			legal = L.legal ~= false },
		stance = { x = px, y = py, set = true },
		target = { x = m.x, y = m.y, set = true, on = m.on },
		scripted = true, swing = { back = back, stop = sol.release },
	}
end

-- A person's throw in match.near. A baton at a field kubb (the plan's own circle on
-- it) goes from the next of match.near's distances: on the band the first time round,
-- one band long the second (the overpower cost), then on the band again. Every other
-- throw is a swing on the dial at the middle of the plan's power band and its
-- release, sampled at 60 Hz whatever the match's frame time (the swing is the input,
-- so the corpus still does not depend on dt). Returns the action.
local function personThrow(match, need)
	local dt = 1 / 60
	local aim = call("aim").aim
	if need.setup.projectile == "baton" and aim.marker.kind == "field" then
		match.k = match.k + 1
		local n = #match.near
		local d = match.near[(match.k - 1) % n + 1]
		local a = nearAction(match, need, aim, d, ((match.k - 1) // n) % 2 == 1 and 1 or 0)
		call("apply", a)
		return a
	end
	local plan = aim.plan
	local f
	for _, arm in ipairs(swingArms((plan.powerLo + plan.powerHi) / 2, plan.release)) do
		f = call("frame", { dt = dt, arm = arm })
		if f.action then return f.action end
	end
	return call("frame", { dt = dt }).action -- let go: the release
end

-- A person's throw on the dial (match.person, 1.5.0): a kubb tossed at the circle as the
-- session puts it, or near the middle of the computer's half (middleKubbs); a baton at the
-- circle, or wide of everything (wideBatons, a spot by the far sideline); a baton to go at
-- the circle. `over` bands past the middle of the power band. Returns the action.
local MIDDLE = { { -0.35, 4.55 }, { 0.3, 4.7 }, { -0.1, 4.9 }, { 0.45, 4.5 }, { 0.05, 4.65 }, { -0.4, 4.8 } }
local function dialThrow(match, need, over)
	local dt = 1 / 60
	if need.kind == "throw" then
		if need.setup.projectile == "kubb" and match.middleKubbs then
			match.m = (match.m or 0) + 1
			local spot = MIDDLE[(match.m - 1) % #MIDDLE + 1]
			call("setTarget", { x = spot[1], y = spot[2] })
		elseif need.setup.projectile == "baton" and match.wideBatons and not need.setup.kingShot then
			call("setTarget", { x = 2.45, y = 6.2 })
		end
	end
	local plan = call("aim").aim.plan
	local f
	local back = (plan.powerLo + plan.powerHi) / 2 + (over or 0) * (plan.powerHi - plan.powerLo)
	for _, arm in ipairs(swingArms(back, plan.release)) do
		f = call("frame", { dt = dt, arm = arm })
		if f.action then return f.action end
	end
	return call("frame", { dt = dt }).action -- let go: the release
end

-- m28: played as its actor, the log kept with each action's sender; then applied again
-- through applyFrom with the live check, then rebuilt. The hashes are the second pass's,
-- and the rebuild's last.
local HOST = "memberHost00"
local function playChecked(match, dt)
	local o = match.opts
	local mine = o.teams.A.players[1].key
	call("new", o)
	local log = {}
	local frames = 0
	while true do
		local need = call("need")
		if need.kind == "over" then break end
		if need.kind == "throw" and need.cpu then
			local f = call("frame", { dt = dt })
			frames = frames + 1
			if frames > 200000 then error(match.name .. ": no action in 200000 frames") end
			if f.action then log[#log + 1] = { a = f.action, from = HOST } end
		elseif need.kind == "throw" then
			local a = dialThrow(match, need, 0)
			if not a then error(match.name .. ": the person's swing did not throw") end
			log[#log + 1] = { a = a, from = mine }
		elseif need.kind == "raise" then
			local a = { type = "raise" }
			call("apply", a)
			log[#log + 1] = { a = a, from = mine }
		elseif need.kind == "punish" then
			local a = { type = "punish", x = need.cursor.x, y = need.cursor.y }
			call("apply", a)
			log[#log + 1] = { a = a, from = mine }
		end
	end
	local last = call("hash").hash
	call("new", o)
	local res = { name = match.name, start = call("hash").hash, actions = {} }
	local ctx = { host = HOST }
	for i, e in ipairs(log) do
		local r = call("applyFrom", { a = e.a, from = e.from, ctx = ctx, check = true })
		if r.ok == false then error(match.name .. ": action " .. i .. " refused: " .. tostring(r.refused) .. " " .. tostring(r.why)) end
		res.actions[#res.actions + 1] = { type = e.a.type, hash = call("hash").hash }
	end
	if res.actions[#res.actions].hash ~= last then error(match.name .. ": the checked match ends elsewhere") end
	local rb = call("rebuild", { setup = o, log = log, ctx = ctx, use = true })
	if not rb.ok or rb.hash ~= last or call("hash").hash ~= last then
		error(match.name .. ": the rebuild does not end on the match's hash: " .. tostring(rb.why))
	end
	res.actions[#res.actions + 1] = { type = "rebuild", hash = rb.hash }
	local need = call("need")
	res.winner, res.turns = need.winner, need.turn
	return res
end

-- m29: the blind throw to go. Each side's baton swung on the dial until the release holds
-- it, sealed with a fixed salt (a test's: a client's comes from its platform's random
-- source), the commitments applied, then both reveals through applyFrom with the check.
local SALTS = { A = string.rep("5a17", 8), B = string.rep("b0b5", 8) }
local function dialHeld(over)
	local dt = 1 / 60
	local plan = call("aim").aim.plan
	local back = (plan.powerLo + plan.powerHi) / 2 + (over or 0) * (plan.powerHi - plan.powerLo)
	for _, arm in ipairs(swingArms(back, plan.release)) do
		local f = call("frame", { dt = dt, arm = arm })
		if f.held then return f.held end
	end
	local f = call("frame", { dt = dt })
	return f.held
end

local function playBlind(match, dt)
	local o = match.opts
	local key = { A = o.teams.A.players[1].key, B = o.teams.B.players[1].key }
	call("new", o)
	local res = { name = match.name, start = call("hash").hash, actions = {} }
	local function rec(t) res.actions[#res.actions + 1] = { type = t, hash = call("hash").hash } end
	local reveals = {}
	local commits = 0
	while true do
		local need = call("need")
		if need.kind == "over" then
			res.winner, res.turns = need.winner, need.turn
			break
		end
		if need.kind == "togo" and need.side then
			local held = dialHeld(need.side == "B" and 1 or 0)
			if not held then error(match.name .. ": the baton to go was not held") end
			local s = call("togoSeal", { salt = SALTS[held.side] })
			if not s.ok then error(match.name .. ": togoSeal: " .. tostring(s.why)) end
			reveals[held.side] = s.reveal
			commits = commits + 1
			rec("togoCommit")
		elseif need.kind == "togo" then
			if #(need.reveal or {}) == 0 then error(match.name .. ": nothing to reveal") end
			for _, side in ipairs(need.reveal) do
				local r = call("applyFrom", { a = reveals[side], from = key[side], ctx = { host = key.A }, check = true })
				if r.ok == false then error(match.name .. ": the reveal was refused: " .. tostring(r.why)) end
				rec("togoReveal")
			end
		elseif need.kind == "throw" then
			local a = dialThrow(match, need, 0)
			if not a then error(match.name .. ": the person's swing did not throw") end
			rec(a.type)
		elseif need.kind == "raise" then
			call("apply", { type = "raise" }); rec("raise")
		elseif need.kind == "punish" then
			call("apply", { type = "punish", x = need.cursor.x, y = need.cursor.y }); rec("punish")
		end
	end
	if commits ~= 2 then error(match.name .. ": " .. commits .. " commitments, not two") end
	return res
end

-- (1.5.0) Every throw and baton to go of every match is held to the live check just before
-- it is applied (check.throw: a person's to the dial, the computer's made again and
-- compared exactly; check.togo for a baton to go), and a match fails on any it refuses: the
-- corpus is honest play, and the check must take all of it. The driver's scripted
-- stand-ins for a person (m13 to m17's short batons, built from the plan, not swung) are
-- not the dial's and are passed over. The check reads the session and changes nothing, so
-- no hash moves for it. tools/trustcheck.lua does the same natively and times it.
local function checking(name)
	local S = tw.web.session.Session
	local check, session = tw.web.check, tw.web.session
	local orig = { applyThrow = S.applyThrow, applyTogo = S.applyTogo }
	S.applyThrow = function(self, a)
		if self.kind == "match" and type(a) == "table" and not (a.scripted and not session.cpuThrow(self, self.setup)) then
			local r = check.throw(self, a)
			if not r.ok then error(name .. ": the live check refused throw " .. tostring(a.seq) .. ": " .. tostring(r.why), 0) end
		end
		return orig.applyThrow(self, a)
	end
	S.applyTogo = function(self, a, revealed)
		if self.kind == "match" and self.phase == "togo" and type(a) == "table" and not a.scripted and self.togo
			and not self.togo.acts[a.side] and not self:togoCpu(a.side) then
			local r = check.togo(self, a)
			if not r.ok then error(name .. ": the live check refused a baton to go: " .. tostring(r.why), 0) end
		end
		return orig.applyTogo(self, a, revealed)
	end
	return function() S.applyThrow, S.applyTogo = orig.applyThrow, orig.applyTogo end
end

-- m27: record mode, an event at a time, the hash of the game file after each.
local function playRecord(match)
	local fnv = tw.web.session.fnv
	local function h(r) return fnv(r.notation.text .. "\n" .. json.encode(r.warnings)) end
	local res = { name = match.name, actions = {} }
	local r = call("record.new", { game = RECORD_GAME.setup, want = { notation = true } })
	res.start = h(r)
	for _, e in ipairs(RECORD_GAME.events) do
		r = call("record.add", { event = e, want = { notation = true } })
		res.actions[#res.actions + 1] = { type = e.type, hash = h(r) }
	end
	r = call("record.undo", { want = { notation = true } })
	res.actions[#res.actions + 1] = { type = "undo", hash = h(r) }
	r = call("record.add", { event = RECORD_GAME.events[#RECORD_GAME.events], want = { notation = true } })
	res.actions[#res.actions + 1] = { type = "baton", hash = h(r) }
	res.winner, res.turns = r.state.winner, r.state.turn
	return res
end

-- dt: the frame time fed to frame (1/60 by default: what a 60 fps host gives).
function golden.play(match, dt)
	dt = dt or 1 / 60
	if match.record then return playRecord(match) end
	call("useTune", { name = "pointer" })
	-- (1.5.0) the plays Choose names in this match, for wantPlay
	local seen = {}
	local decide = tw.cpu.decide
	tw.cpu.decide = function(...)
		local d = decide(...)
		if d.why and d.why.play then seen[d.why.play] = (seen[d.why.play] or 0) + 1 end
		return d
	end
	local unhook = checking(match.name)
	local play = golden.playMatch
	if match.checked then play = playChecked elseif match.blind then play = playBlind end
	local ok, res = pcall(play, match, dt, seen)
	unhook()
	tw.cpu.decide = decide
	if not ok then error(res, 0) end
	if match.wantPlay and not seen[match.wantPlay] then
		error(match.name .. ": the computer never played " .. match.wantPlay)
	end
	return res
end

function golden.playMatch(match, dt, seen)
	call("new", match.opts)
	local res = { name = match.name, start = call("hash").hash, actions = {} }
	local frames = 0
	match.k = 0
	while true do
		local need = call("need")
		if need.kind == "over" then
			res.winner, res.turns = need.winner, need.turn
			break
		end
		local typ
		-- a resignation (1.5.0): at the start of turn `turn`, by `side`, at once when it is
		-- that side's turn (now) or pending until it is
		local rs = match.resign
		if rs and not rs.done and need.turn and need.turn >= rs.turn and need.kind == "throw"
			and ((rs.now and need.side == rs.side) or (not rs.now and need.side ~= rs.side)) then
			rs.done = true
			local r = call("apply", { type = "resign", side = rs.side })
			if r.ok == false then error(match.name .. ": the resignation was refused: " .. tostring(r.why)) end
			if not rs.now and not call("need").resignPending then error(match.name .. ": no resignation pending") end
			res.actions[#res.actions + 1] = { type = "resign", hash = call("hash").hash }
			need = call("need")
			if need.kind == "over" then
				res.winner, res.turns = need.winner, need.turn
				break
			end
		end
		if match.person and need.kind == "togo" and need.side then
			-- the baton to go (1.4.0): round 1 of togoTie both from the same swing, a tie;
			-- after it A's a band longer
			local over = 0
			if match.togoTie and need.round > 1 and need.side == "A" then over = 1 end
			local a = dialThrow(match, need, over)
			if not a then error(match.name .. ": the baton to go did not throw") end
			typ = a.type
			if match.togoTie and need.round > 1 then match.tied = true end
		elseif match.person and need.kind == "throw" and not need.cpu then
			local a = dialThrow(match, need, 0)
			if not a then error(match.name .. ": the person's swing did not throw") end
			typ = a.type
		elseif match.person and need.kind == "raise" and not need.cpu then
			typ = "raise"
			local ok = false
			if match.anyOrder and need.lying and #need.lying > 1 then
				-- the last lying kubb first, on its last end
				local k = need.lying[#need.lying]
				local c = k.choices and k.choices[#k.choices]
				local r = call("apply", { type = "raise", kubb = k.id, which = c and c.which })
				ok = r.ok ~= false
				if ok then match.anyRaised = (match.anyRaised or 0) + 1 end
			end
			if not ok then call("apply", { type = "raise" }) end
		elseif match.person and need.kind == "punish" and not need.cpu then
			typ = "punish"; call("apply", { type = "punish", x = need.cursor.x, y = need.cursor.y })
		elseif match.cpuPlay and need.cpu and need.kind ~= "togo" then
			-- the computer's turn on request (1.4.0): every step's action and hash
			local r = call("cpuPlay", {})
			for _, st in ipairs(r.steps) do
				res.actions[#res.actions + 1] = { type = st.a.type, hash = st.h }
			end
			match.cpuPlays = (match.cpuPlays or 0) + #r.steps
		elseif need.kind == "throw" and not need.cpu and match.near then
			local a = personThrow(match, need)
			if not a then error(match.name .. ": the person's swing did not throw") end
			typ = a.type
		elseif need.kind == "raise" and not need.cpu and match.near then
			typ = "raise"; call("apply", { type = "raise" })
		elseif need.kind == "punish" and not need.cpu and match.near then
			typ = "punish"; call("apply", { type = "punish", x = need.cursor.x, y = need.cursor.y })
		else
			local f = call("frame", { dt = dt, speed = match.speed })
			frames = frames + 1
			if frames > 200000 then error(match.name .. ": no action in 200000 frames") end
			typ = f.action and f.action.type
		end
		if typ then
			res.actions[#res.actions + 1] = { type = typ, hash = call("hash").hash }
		end
	end
	-- what each 1.5.0 match is there to show, or it fails
	if match.togoTie and not match.tied then error(match.name .. ": no tie in the throw to go") end
	if match.anyOrder and not match.anyRaised then error(match.name .. ": no kubb raised out of order") end
	if match.cpuPlay and not match.cpuPlays then error(match.name .. ": cpuPlay played nothing") end
	if match.resign and not match.resign.done then error(match.name .. ": no resignation") end
	return res
end

tw.golden = golden
