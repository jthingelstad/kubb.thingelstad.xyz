-- The opening round shares the session's action checks, number conversions,
-- aim memory and seeded stream. Install its methods once per Lua state.
import "core/togo"
import "core/match"
import "core/autothrow"
import "core/camera"
import "core/frame"
import "core/pitch"
import "session/throw"
import "session/sha256"
local cmatch, togo, autothrow = tw.match, tw.togo, tw.autothrow
local camera, frame, pitch = tw.camera, tw.frame, tw.pitch
local json, throw = tw.web.json, tw.web.throw

local function install(session, Session, shared)
	local isCpu, stampOf, throwProblem = session.isCpu, session.stampOf, session.throwProblem
	local F, I, rngFor = shared.float, shared.integer, shared.rngFor
	local memOf, plainSetup = shared.memOf, shared.plainSetup

	-- ---------- the throw to go (1.4.0; docs/SESSION.md "The throw to go") ----------
	-- Before turn 1, each team throws one baton from its own baseline at the king (core/togo).
	-- Blind and simultaneous: each side's baton is an action of its own ({ type = "togo",
	-- side, round, ... }, no seq: it is no throw of the match), kept until both are in; then
	-- each is thrown on its own world, the pitch as the match starts, the two are judged
	-- (togo.decide) and one recording shows both. A computer's baton is the engine's, made
	-- when the people's are in (mix(seed, 5, ...)), so it never sees theirs.

	-- Does the computer throw `side`'s baton to go (the side's first player is a computer,
	-- or the computer plays the side whole)?
	function Session:togoCpu(side)
		if isCpu(self, side) then return true end
		return cmatch.togoThrower(self.m, side).cpu == true
	end

	-- The sides that still owe a baton to go (a person's to throw), in A, B order. In a blind
	-- throw to go (1.5.0) a side that has committed owes none: it owes its reveal
	-- (togoPending).
	function Session:togoOwed()
		local out = {}
		local tg = self.togo
		if not tg then return out end
		local commits = tg.commits or {}
		for _, side in ipairs { "A", "B" } do
			if not tg.acts[side] and not commits[side] and not self:togoCpu(side) then out[#out + 1] = side end
		end
		return out
	end

	-- The people's sides whose baton is not in yet (thrown, or revealed in a blind throw to
	-- go): the round is thrown once there are none.
	function Session:togoPending()
		local out = {}
		local tg = self.togo
		if not tg then return out end
		for _, side in ipairs { "A", "B" } do
			if not tg.acts[side] and not self:togoCpu(side) then out[#out + 1] = side end
		end
		return out
	end

	-- The phase starts (or a round starts again): the aim memory a fresh throw state has, and
	-- this client's baton set up.
	function Session:togoBegin()
		self.ts = throw.new { scene = self.opts.scene, surface = self.opts.surface, ground = self:groundOf(), set = self.opts.set }
		self.pre = { side = nil, lastThrower = nil, mem = memOf(self.ts) }
		self.phase = "togo"
		self.card, self.windInfo, self.settle = nil, nil, nil
		-- (1.5.0) a blind round's baton held for its seal and the reveals this client made:
		-- this client's only, never in the snapshot, gone with the round
		self.togoHeld, self.togoReveals = nil, {}
		self:togoPrepare()
	end

	-- The side whose baton to go this client throws next: the first side, A then B, that owes
	-- one and that this client controls (one device: A's, then B's), or, when setControl gave a
	-- `togo` list (a pitch), the first owed side in it.
	function Session:togoMine()
		local only = self.control.togo
		local held = self.togoHeld and self.togoHeld.side
		for _, s2 in ipairs(self:togoOwed()) do
			if self.control[s2] and (not only or only[s2]) and s2 ~= held then return s2 end
		end
		return nil
	end

	-- Set this client's next baton to go up (togoMine).
	function Session:togoPrepare()
		local side = self:togoMine()
		self.togoAt = side
		if not side then
			self.setup = nil
			return
		end
		local setup = cmatch.togoSetup(self.m, side)
		self.setup = setup
		local ts = self.ts
		ts.throwLevel = setup.thrower.throw
		ts.kingGuard = nil -- a baton to go is thrown at the king
		throw.prepare(ts, setup)
		self.frameSide = side
		ts.level = setup.thrower.level
		ts.watching, ts.scripted = false, false
		-- no wind: the two batons are judged against each other, thrown on two worlds
		ts.windX, ts.windY, ts.windText = 0, 0, nil
		-- the starting circle: short of the king on the ground, at the arc a baton to go is
		-- thrown on (togo.tune; the person may move either)
		if togo.tune.arc then throw.setArc(ts, togo.arc()) end
		local kx, ky = pitch.king.x, pitch.king.y - togo.tune.markerShort
		throw.setTarget(ts, kx, ky, false)
		self.rail = { r1 = "TO GO" }
		ts.railName = self:railName(setup)
	end

	-- The computer's baton to go for `side` in this round: an action as a person's, made by
	-- the engine (togo.cpuThrow at the thrower's level, the computer's scatter).
	function Session:togoCpuAction(side)
		local tg = self.togo
		local setup = cmatch.togoSetup(self.m, side)
		local th = setup.thrower
		local level = th.level or self.opts.computer or autothrow.tune.level
		local r = rngFor(self, 5, 2 * tg.round + (side == "B" and 1 or 0))
		local c = togo.cpuThrow(setup, r, level, tw.web.tune.throw.cpuScatter)
		local L = c.launch
		local a = {
			type = "togo", side = side, round = tg.round, how = "baton", cpu = true,
			launch = { speed = L.speed, loft = L.loft, swivel = L.swivel, tilt = L.tilt or 0, tumble = L.tumble or 0,
				legal = L.legal ~= false, tip = L.tip },
			stance = { x = c.x, y = c.y, set = true },
			target = { x = c.tx, y = c.ty, set = true },
			scripted = true,
		}
		if c.swing then a.swing = { back = c.swing.back, stop = c.swing.releaseAngle } end
		return json.decode(json.encode(a))
	end

	-- One baton to go thrown on its own world: the throw state it was thrown on, its
	-- recording, its gap to the king (togo.gap) and whether the king fell.
	function Session:togoFire(a)
		local side = a.side
		local setup = cmatch.togoSetup(self.m, side)
		local ts = throw.new { scene = self.opts.scene, surface = self.opts.surface, ground = self.ground, set = self.opts.set }
		ts.throwLevel = setup.thrower.throw
		throw.prepare(ts, setup)
		ts.level = setup.thrower.level
		ts.windX, ts.windY, ts.windText = 0, 0, nil
		local st, tg = a.stance or {}, a.target or {}
		ts.playerX, ts.playerY, ts.stanceSet = F(st.x), F(st.y), st.set and true or false
		ts.markerX, ts.markerY, ts.markerSet, ts.markerOnId = F(tg.x), F(tg.y), tg.set and true or false, tg.on
		local l = a.launch or {}
		local L = { speed = F(l.speed), loft = F(l.loft), swivel = F(l.swivel), tilt = F(l.tilt or 0),
			tumble = F(l.tumble or 0), legal = l.legal ~= false, tip = F(l.tip) }
		local verdicts
		if a.verdicts then
			verdicts = { powerV = I(a.verdicts.powerV), releaseV = I(a.verdicts.releaseV), steady = a.verdicts.steady,
				sideV = a.verdicts.sideV and I(a.verdicts.sideV) or nil }
		end
		local sw = a.swing
		ts.scripted = a.scripted and true or false
		ts.watching, ts.cpuTarget, ts.camMix = false, false, 0
		local rec = throw.fire(ts, L, "baton", { scripted = ts.scripted, verdicts = verdicts, back = sw and F(sw.back), stop = sw and F(sw.stop) })
		local gap, toppled = togo.gap(ts.last.res, setup.batonId)
		local b = ts.last.res.bodies[setup.batonId]
		return ts, rec, gap, toppled, b
	end

	-- The frame the throw to go is shown in on this client: A's, unless it plays B alone.
	function Session:togoSide()
		if self.control.B and not self.control.A then return "B" end
		return "A"
	end

	-- Both batons are in: throw both, judge them, and start turn 1 (or throw again).
	function Session:togoResolve()
		local tg = self.togo
		local lasts, e, res = {}, {}, {}
		local view = session.viewSide or self:togoSide()
		for _, side in ipairs { "A", "B" } do
			local ts, rec, gap, toppled, b = self:togoFire(tg.acts[side])
			lasts[side] = ts.last
			e[side] = { gap = gap, toppled = toppled }
			local mm = togo.mm(gap)
			local r = { gap = gap ~= math.huge and F(gap) or nil, mm = mm ~= math.huge and mm or nil, toppled = toppled,
				cpu = tg.acts[side].cpu or nil, verdicts = rec.result.verdicts }
			if b then
				-- where the baton came to rest, in the frame the recording is in
				local x, y = b.x, b.y
				if side ~= view then x, y = frame.point("B", x, y) end
				r.restX, r.restY = F(x), F(y)
			end
			res[side] = r
		end
		local v = togo.decide(e)
		local rounds = tg.round
		-- the king shown: the one that fell (so its fall is seen), else the winner's
		local kingFrom = (e.A.toppled and "A") or (e.B.toppled and "B") or v.first or "A"
		local result = { togo = true, A = res.A, B = res.B, first = v.first, how = v.how, why = v.why, round = rounds }
		result.text = togo.text(e, v, rounds)
		local rec = throw.togoRecording(lasts, view, kingFrom, result)
		-- the camera it is shown through: at the viewer's end, the king and both batons in it
		-- (1.4.1: from a person's eyes on the viewer's baseline, a point 2 m out stands for
		-- the viewer's own baton leaving, where before the baseline itself was kept)
		local pts = { { 0, 2, 0 }, { 0, pitch.king.y, 0.4 }, { 0, pitch.length, 0 } }
		for _, side in ipairs { "A", "B" } do
			if res[side].restX then pts[#pts + 1] = { res[side].restX, res[side].restY, 0 } end
		end
		local cam = camera.fromEnd(nil, pts, session.viewBox, "end")
		self.togoShow = { lasts = lasts, side = view, kingFrom = kingFrom, cam = cam }
		self.recSide = view
		self.togoLast = result
		if v.how == "again" then
			self.togo = { round = rounds + 1, acts = {} }
			self:togoBegin()
		else
			cmatch.setFirst(self.m, v.first, result.text)
			self.togo, self.togoAt = nil, nil
			self.ts = throw.new { scene = self.opts.scene, surface = self.opts.surface, ground = self:groundOf(), set = self.opts.set }
			self.side, self.lastThrower = nil, nil
			self:advance()
		end
		rec.seq = nil
		self.recording, self.recordSource = rec, self.togoShow
		return rec
	end

	-- What a baton to go keeps of each part of its action (applyTogo, 1.4.2): field and type.
	local TOGO_KEEP = {
		launch = { speed = "number", loft = "number", swivel = "number", tilt = "number", tumble = "number",
			legal = "boolean", noseDown = "number", rollLand = "number", spin = "number", wobble = "number",
			scatter = "number", tip = "number" },
		stance = { x = "number", y = "number", set = "boolean" },
		target = { x = "number", y = "number", set = "boolean", on = "string" },
		swing = { back = "number", stop = "number", cant = "number" },
		verdicts = { powerV = "number", releaseV = "number", steady = "boolean", sideV = "number" },
		plan = { release = "number", tilt = "number", spin = "number" },
	}

	-- A baton to go from this client or another: { type = "togo", side, round, launch, stance,
	-- target, swing?, verdicts?, plan?, input?, at? }. Refused (ok = false, why) out of its
	-- phase or round, for a side that has thrown or that the computer throws for. Returns
	-- { ok, recording? (once both are in), need }.
	function Session:applyTogo(a, revealed)
		local tg = self.togo
		local function no(why) return { ok = false, why = why, need = self:need() } end
		if self.kind ~= "match" or self.phase ~= "togo" or not tg then return no("no throw to go") end
		if type(a) ~= "table" or I(a.round) ~= tg.round then return no("not this round") end
		local side = a.side
		if side ~= "A" and side ~= "B" then return no("no such side") end
		if tg.acts[side] then return no("thrown") end
		if self:togoCpu(side) then return no("the computer's") end
		-- (1.5.0) a blind throw to go takes a person's baton only as a reveal of its commitment
		if self.opts.togoBlind and not revealed then return no("blind: commit, then reveal") end
		if type(a.launch) ~= "table" then return no("no launch") end
		-- (1.4.2) its numbers held to the bounds a throw's are, before anything changes
		local problem = throwProblem(a)
		if problem then return no(problem) end
		local stamp = stampOf(a.at)
		-- kept (in the snapshot while the other baton is owed) with only the fields a baton
		-- reads, so nothing a client added rides along (session/namecheck checks each string).
		-- Since 1.4.2 inside each part too: only the fields the engine reads (togoFire, and
		-- session/check's plan), each of the type the engine writes, so a junk field cannot make
		-- every strict restore refuse the match. An honest baton has nothing else and keeps all.
		local keep = {}
		for _, k in ipairs { "type", "side", "round", "how", "scripted" } do keep[k] = a[k] end
		for part, fields in pairs(TOGO_KEEP) do
			local p = a[part]
			if type(p) == "table" then
				local q = {}
				for k, want in pairs(fields) do
					if type(p[k]) == want then q[k] = p[k] end
				end
				keep[part] = q
			end
		end
		if a.input == "pointer" or a.input == "touch" then keep.input = a.input end
		keep.at = stamp
		tg.acts[side] = json.decode(json.encode(keep))
		if stamp then self.finish = stamp end
		if self.togoReveals then self.togoReveals[side] = nil end
		if #self:togoPending() > 0 then
			-- a new baton only when this client's changes (the side it threw is in): the other
			-- side's arriving leaves the baton it is aiming or swinging as it is
			if self:togoMine() ~= self.togoAt then self:togoPrepare() end
			return { ok = true, need = self:need() }
		end
		for _, s2 in ipairs { "A", "B" } do
			if not tg.acts[s2] then tg.acts[s2] = self:togoCpuAction(s2) end
		end
		local rec = self:togoResolve()
		return { ok = true, recording = rec, need = self:need() }
	end

	-- ---------- the blind throw to go (1.5.0; docs/SESSION.md "The blind throw to go") ----------
	-- In a match started with togoBlind, each side first sends a commitment to its baton (a
	-- SHA-256 over the baton action's text and a salt only it knows) and reveals the baton and
	-- the salt only once every person's side has committed, so a side that throws second
	-- cannot choose its baton knowing the first. A reveal that is not the baton committed is
	-- refused. The computer's baton is the engine's, made once the people's are revealed, as
	-- in the open form.

	-- What a commitment is over: the purpose, the side and round (so a commitment cannot be
	-- used for another side or round), the salt, then the baton action's text, exactly as the
	-- reveal carries it.
	session.TOGO_COMMIT = "kubb-togo-commit-1"
	function session.togoCommitOf(side, round, baton, salt)
		return tw.web.sha256(session.TOGO_COMMIT .. "|" .. tostring(side) .. "|" .. tostring(round) .. "|"
			.. tostring(salt) .. "|" .. tostring(baton))
	end

	-- A salt: 32 to 128 lowercase hex characters (16 to 64 bytes from the platform's secure
	-- random source). The engine makes none: it has no randomness an opponent cannot work out.
	local function saltOk(v)
		return type(v) == "string" and #v >= 32 and #v <= 128 and v:match("^[0-9a-f]+$") ~= nil
	end
	session.saltOk = saltOk
	local function commitOk(v) return type(v) == "string" and #v == 64 and v:match("^[0-9a-f]+$") ~= nil end
	session.commitOk = commitOk
	-- The longest baton text a reveal carries (the pitch server takes an action of 4 KB).
	session.TOGO_BATON_MAX = 3072

	-- { type = "togoCommit", side, round, commit }: refused (ok = false, why) unless this is a
	-- blind throw to go in this round, for a person's side that has neither committed nor
	-- thrown. Returns { ok, need }.
	function Session:applyTogoCommit(a)
		local tg = self.togo
		local function no(why) return { ok = false, why = why, need = self:need() } end
		if self.kind ~= "match" or self.phase ~= "togo" or not tg then return no("no throw to go") end
		if not self.opts.togoBlind then return no("not a blind throw to go") end
		if type(a) ~= "table" or I(a.round) ~= tg.round then return no("not this round") end
		local side = a.side
		if side ~= "A" and side ~= "B" then return no("no such side") end
		if tg.acts[side] then return no("thrown") end
		if self:togoCpu(side) then return no("the computer's") end
		if tg.commits and tg.commits[side] then return no("committed") end
		if not commitOk(a.commit) then return no("not a commitment: 64 lowercase hex characters") end
		-- (made only here: a refused commitment leaves the snapshot as it was)
		tg.commits = tg.commits or {}
		tg.commits[side] = a.commit
		if self:togoMine() ~= self.togoAt then self:togoPrepare() end
		return { ok = true, need = self:need() }
	end

	-- { type = "togoReveal", side, round, salt, baton }: `baton` the baton action's JSON text
	-- exactly as committed. Refused unless the side committed, every person's side has
	-- committed, and session.togoCommitOf(side, round, baton, salt) is its commitment; then
	-- the baton is taken as applyTogo takes an open one (its own refusals too). Returns
	-- applyTogo's { ok, recording?, need }.
	function Session:applyTogoReveal(a)
		local tg = self.togo
		local function no(why) return { ok = false, why = why, need = self:need() } end
		if self.kind ~= "match" or self.phase ~= "togo" or not tg then return no("no throw to go") end
		if not self.opts.togoBlind then return no("not a blind throw to go") end
		if type(a) ~= "table" or I(a.round) ~= tg.round then return no("not this round") end
		local side = a.side
		if side ~= "A" and side ~= "B" then return no("no such side") end
		if tg.acts[side] then return no("thrown") end
		local commits = tg.commits or {}
		if not commits[side] then return no("not committed") end
		for _, s2 in ipairs { "A", "B" } do
			if not tg.acts[s2] and not commits[s2] and not self:togoCpu(s2) then
				return no("waiting for the other side's commitment")
			end
		end
		if not saltOk(a.salt) then return no("not a salt: 32 to 128 lowercase hex characters") end
		if type(a.baton) ~= "string" or #a.baton > session.TOGO_BATON_MAX then return no("not a baton's text") end
		if session.togoCommitOf(side, tg.round, a.baton, a.salt) ~= commits[side] then
			return no("not the baton committed")
		end
		local ok, b = pcall(json.decode, a.baton)
		if not ok or type(b) ~= "table" or b.type ~= "togo" or b.side ~= side or I(b.round) ~= tg.round then
			return no("the baton committed is not this side's baton to go")
		end
		return self:applyTogo(b, true)
	end

	-- The baton a blind throw to go's release held (Session:frame's `held`), sealed with the
	-- client's salt: its commitment applied here (as every other client will apply it) and its
	-- reveal kept for when every side has committed. Returns { ok, action (the togoCommit to
	-- send now), reveal (the togoReveal to send once need.reveal names the side), need }.
	function Session:togoSeal(salt)
		local held = self.togoHeld
		if not held then return { ok = false, why = "no baton held", need = self:need() } end
		if not saltOk(salt) then
			return { ok = false, why = "not a salt: 32 to 128 lowercase hex characters", need = self:need() }
		end
		local baton = json.encode(held)
		local c = { type = "togoCommit", side = held.side, round = held.round,
			commit = session.togoCommitOf(held.side, held.round, baton, salt) }
		local r = self:applyTogoCommit(c)
		if not r.ok then return r end
		self.togoHeld = nil
		local rev = { type = "togoReveal", side = held.side, round = held.round, salt = salt, baton = baton }
		self.togoReveals = self.togoReveals or {}
		self.togoReveals[held.side] = rev
		if self:togoMine() ~= self.togoAt then self:togoPrepare() end
		return { ok = true, action = c, reveal = rev, need = self:need() }
	end

	-- The throw to go's need (Session:need).
	function Session:togoNeed()
		local tg = self.togo
		local thrower = {}
		for _, side in ipairs { "A", "B" } do
			local th = cmatch.togoThrower(self.m, side)
			thrower[side] = { id = th.id, name = th.name, level = th.level, key = th.key,
				cpu = self:togoCpu(side) or nil, throw = th.throw }
		end
		local ps = self.togoAt and plainSetup(self.setup) or nil
		if ps then ps.togo = true end
		-- (1.5.0) a blind throw to go: which sides have committed, and the sides whose reveal
		-- this client holds and may send now (every person's side has committed)
		local blind, reveal = nil, nil
		if self.opts.togoBlind then
			local commits = tg.commits or {}
			blind = { committed = { A = commits.A ~= nil, B = commits.B ~= nil }, reveal = {},
				held = self.togoHeld and self.togoHeld.side or nil }
			local all = true
			for _, s2 in ipairs { "A", "B" } do
				if not tg.acts[s2] and not commits[s2] and not self:togoCpu(s2) then all = false end
			end
			for _, s2 in ipairs { "A", "B" } do
				if all and self.togoReveals and self.togoReveals[s2] and not tg.acts[s2] then
					blind.reveal[#blind.reveal + 1] = s2
				end
			end
			reveal = blind.reveal
		end
		return {
			blind = blind, reveal = reveal,
			kind = "togo", round = tg.round, owe = self:togoOwed(), side = self.togoAt, setup = ps,
			thrown = { A = tg.acts.A ~= nil, B = tg.acts.B ~= nil },
			throwers = thrower,
			-- which side's baton the computer throws (not `cpu`: no one acts for the computer
			-- here; the engine makes its baton when the people's are in)
			computer = { A = self:togoCpu("A"), B = self:togoCpu("B") },
			cpu = false,
			["local"] = self.togoAt ~= nil,
			-- the last round's verdict when this is a throw again (a tie, or both kings down)
			again = self.togoLast,
		}
	end
end

tw.web.togo = { install = install }
