-- Playing with people you do not have to trust (1.5.0; docs/SESSION.md "A shared match
-- you do not have to trust"). On a shared pitch every member applies every action; before
-- 1.5 the engine took any action from anyone (a player could throw the other side's baton
-- or resign for the other team), held no live throw to the dial, and a client that fell
-- out of step took whatever snapshot the last actor uploaded. Here:
--
--   trust.sender(s, a, from, ctx)  may member `from` send action `a` now? nil, or why
--   trust.apply(s, a, o)           the checked apply: who sent it, then (o.check) the dial
--                                  or the computer's own throw, then the engine; refused
--                                  before anything changes
--   trust.rebuild(d)               the match made again from its start and its log under
--                                  the same checks: the state a client can trust, and the
--                                  hash a head snapshot it is offered must have
--
-- What the engine cannot know: that `from` is who the pitch says (the pitch server must
-- authenticate its members), and whether a good throw inside the dial came from a good
-- player or a program.
import "core/tw"
import "session/json"
import "session/session"
import "session/check"
import "session/slice"

local json, session, check = tw.web.json, tw.web.session, tw.web.check

local trust = {}

local SIDES = { "A", "B" }

-- The hosts a context names: ctx.host, a member id, or a list of them (every member who
-- was host while the match was played, for a rebuild).
local function hostSet(ctx)
	local out = {}
	local h = type(ctx) == "table" and ctx.host or nil
	if type(h) == "string" and h ~= "" then out[h] = true end
	if type(h) == "table" then
		for _, x in ipairs(h) do if type(x) == "string" and x ~= "" then out[x] = true end end
	end
	return out
end

-- The member ids of side's people: the match's own (each person's `key` in its start,
-- the member id the pitch's matchOptions gave it), or, for a side whose people carry no
-- key, ctx.players[side] ([{ id, cpu? }], doc.match.players). A side the computer plays
-- whole has none, and a computer player is never a person.
local function people(s, ctx, side)
	local out, keyed = {}, false
	if session.isCpu(s, side) then return out end
	local t = s.opts.teams and s.opts.teams[side]
	for _, p in ipairs(t and t.players or {}) do
		if type(p) == "table" and p.cpu ~= true and type(p.key) == "string" and p.key ~= "" then
			out[p.key] = true
			keyed = true
		end
	end
	if not keyed and type(ctx) == "table" and type(ctx.players) == "table" then
		for _, p in ipairs(type(ctx.players[side]) == "table" and ctx.players[side] or {}) do
			if type(p) == "table" and p.cpu ~= true and type(p.id) == "string" and p.id ~= "" then out[p.id] = true end
		end
	end
	return out
end
trust.people = people

-- May member `from` send action `a` to match session s now? nil when it may; else why,
-- and "cpu" as a second value when the only fault is that the computer's throw did not
-- come from the host (trust.apply then takes it if it is exactly the engine's own).
--
-- The rule is seats.actorsFor's for every set of connected members at once, so that it
-- never depends on presence, which two clients can see differently for a moment, and a
-- rebuild from the log (which keeps no presence) agrees with live play:
--   a person's throw, or who throws next: a person of the throwing side, or a host
--   a raise or a punishment kubb: a person of the defending side, or a host
--   a baton to go (open, committed or revealed): a person of that side, or a host
--   a resignation: a person of the side resigning (never a stand-in)
--   the computer's throw: a host
-- and a member who plays neither side and is no host (an observer, a stranger) sends
-- nothing. A host stands in for players who have gone, so a host may act for either
-- person's side; only the pitch server knows whether that side's own player was there.
function trust.sender(s, a, from, ctx)
	if type(from) ~= "string" or from == "" then return "no sender" end
	if type(a) ~= "table" then return "not an action" end
	if s.kind ~= "match" then return "not a match" end
	local t = a.type
	local hosts = hostSet(ctx)
	local mine = {}
	for _, side in ipairs(SIDES) do mine[side] = people(s, ctx, side)[from] == true end
	if t == "resign" then
		local side = a.side
		if side == nil and s.m and s.m.game then side = s.m.game.attacker end
		if side ~= "A" and side ~= "B" then return nil end -- the engine refuses it ("no such side")
		if not mine[side] then return "a resignation for a side the sender is not on" end
		return nil
	end
	if not (mine.A or mine.B or hosts[from]) then return "not a player of this match" end
	local need = s:need()
	if t == "throw" or t == "thrower" then
		if need.kind ~= "throw" then return "no throw now" end
		if need.cpu then
			if t == "thrower" then return "the computer's throw has no thrower to change" end
			if hosts[from] then return nil end
			return "the computer's throw is the host's", "cpu"
		end
		if mine[need.side] or hosts[from] then return nil end
		return "a throw for the other side"
	end
	if t == "raise" or t == "punish" then
		if need.kind ~= t then return "no " .. (t == "raise" and "raise" or "punishment kubb") .. " now" end
		if mine[need.side] or hosts[from] then return nil end
		return "a " .. (t == "raise" and "raise" or "punishment kubb") .. " for the other side"
	end
	if t == "togo" or t == "togoCommit" or t == "togoReveal" then
		if need.kind ~= "togo" then return "no throw to go now" end
		local side = a.side
		if side ~= "A" and side ~= "B" or s:togoCpu(side) then return nil end -- the engine refuses these
		if mine[side] or hosts[from] then return nil end
		return "a baton to go for the other side"
	end
	return nil -- an action the engine does not know: it refuses it
end

local function refuse(s, kind, why)
	return { ok = false, refused = kind, why = why, need = s:need() }
end

-- The baton a reveal carries, as an action (nil when it does not decode).
local function revealed(a)
	if type(a.baton) ~= "string" then return nil end
	local ok, b = pcall(json.decode, a.baton)
	if ok and type(b) == "table" then return b end
	return nil
end

-- The checked apply. o = { from, ctx, check }: the member who sent `a` (the pitch's `m`),
-- the context (ctx.host, a member id or a list; ctx.players for a match whose people carry
-- no keys) and, with check = true, the live check: a person's throw and baton to go held
-- to the dial (check.throw, check.togo), the computer's throw made again and compared
-- exactly. Returns apply's { ok, recording?, need, why?, label? } with, on a refusal,
-- `refused`: "sender" (who sent it), "dial" (a person's throw the dial could not make),
-- "computer" (not the computer's own throw) or "engine" (the engine's own refusal). Every
-- refusal leaves the match as it was.
function trust.apply(s, a, o)
	o = o or {}
	if type(a) ~= "table" then return refuse(s, "engine", "not an action") end
	local why, cpu = trust.sender(s, a, o.from, o.ctx)
	local checked = false
	if why and cpu == "cpu" and o.check then
		-- the computer's throw from a member who is not the host (the host changed while
		-- it was on its way): taken when it is exactly the engine's own, which anyone may
		-- relay
		local r = check.throw(s, a)
		if r.ok then why, checked = nil, true end
	end
	if why then return refuse(s, "sender", why) end
	if o.check and not checked then
		local t = a.type
		local r
		if t == "throw" then
			r = check.throw(s, a)
		elseif t == "togo" and s.phase == "togo" then
			r = check.togo(s, a)
		elseif t == "togoReveal" and s.phase == "togo" then
			-- the commitment first (the engine's own refusal says which part is wrong), then
			-- the baton it hides held to the dial
			local b = revealed(a)
			local tg = s.togo
			local c = tg and tg.commits and tg.commits[a.side]
			if b and c and session.saltOk(a.salt) and session.togoCommitOf(a.side, tg.round, a.baton, a.salt) == c then
				r = check.togo(s, b)
			end
		end
		if r and not r.ok then
			return refuse(s, r.computer and "computer" or "dial", r.why or "not a throw the dial could make")
		end
	end
	local ok, r = pcall(s.apply, s, a)
	if not ok then return refuse(s, "engine", tostring(r)) end
	if type(r) == "table" and r.ok == false then r.refused = "engine" end
	return r
end

trust.NOBODY = { sides = {}, cpu = false }
trust.MAX_ACTIONS = 10000 -- replay.MAX_ACTIONS
trust.MAX_TURNS = 2000    -- replay.MAX_TURNS

-- The match made again (docs/SESSION.md "Rebuilding a match"). d = { start | setup, h0?,
-- log = [{ a, from (or m, the pitch's), h? }], ctx, check (default true), head? = { h,
-- snap? } }. From the start (a snapshot: refused unless it is a match's first, exactly
-- what newMatch makes from its options, session.startCheck; then restored strictly) or the setup (newMatch's
-- options), every action of the log through trust.apply in order, stopping at the first
-- that is refused: the match is out of step there, and the state is the last good
-- action's. Returns the session and { ok, applied, total, hash, snap, over, outOfStep,
-- refusedAt?, why?, differsAt?, h0ok, verified? }: `applied` the actions taken, `refusedAt`
-- the 0-based index of the first refused (its `why`), `differsAt` the first whose `h` is not
-- the hash the engine made (the action was taken: the sender's engine disagreed, or it
-- lied), `h0ok` false when the start's hash is not h0 (then nothing is applied), `verified`
-- with head given: the rebuilt hash is head.h (and the rebuilt snapshot is head.snap, when
-- given). ok: none of those.
function trust.rebuild(d)
	assert(type(d) == "table" and (type(d.start) == "string" or type(d.setup) == "table") and type(d.log) == "table",
		"rebuild: { start | setup, log, ctx }")
	assert(#d.log <= trust.MAX_ACTIONS, "rebuild: a log is at most " .. trust.MAX_ACTIONS .. " actions")
	local s
	if type(d.start) == "string" then
		-- a start, exactly what newMatch makes from the options in it (session.startCheck):
		-- never a match part way or finished, whatever its hash
		local ok, why = session.startCheck(d.start)
		if not ok then error("rebuild: the start is " .. tostring(why), 0) end
		s = session.restore(d.start, trust.NOBODY, { strict = true })
	else
		s = session.newFromSetup(d.setup)
	end
	-- (2.1.0) a shared match is never a Kid match: Kid is a game of its own on one device
	-- (docs/notes/kid-mode.md "Its own game, offline"), and a pitch on this engine never
	-- starts one (pitch/lobby), so a start or setup that makes one is refused
	if s.kind == "match" and s.opts.rules == "kid" then
		error("rebuild: a shared match is never a Kid match", 0)
	end
	s:setControl(trust.NOBODY)
	local check = d.check ~= false
	local out = { total = #d.log, applied = 0, h0ok = true }
	if d.h0 ~= nil and s:hash() ~= d.h0 then
		out.h0ok, out.outOfStep, out.refusedAt, out.why = false, true, 0, "the start's hash is not h0"
	else
		for i, e in ipairs(d.log) do
			tw.web.slice.point() -- (1.7.0) a sliced rebuild may stop between actions
			local a = type(e) == "table" and e.a or nil
			local from = type(e) == "table" and (e.from or e.m) or nil
			local r = type(a) == "table" and trust.apply(s, a, { from = from, ctx = d.ctx, check = check })
				or { ok = false, why = "a log entry is { a, from, h? }" }
			if r.ok == false then
				out.refusedAt, out.why, out.refused = i - 1, r.why, r.refused
				break
			end
			out.applied = i
			if e.h ~= nil and out.differsAt == nil and s:hash() ~= e.h then out.differsAt = i - 1 end
			if s.kind == "match" and s.m.game.turn > trust.MAX_TURNS and i < #d.log then
				out.refusedAt, out.why = i, "past the longest match a rebuild plays"
				break
			end
		end
	end
	out.snap = s:snapshot()
	out.hash = session.fnv(out.snap)
	out.over = s.phase == "over"
	out.outOfStep = out.refusedAt ~= nil or out.differsAt ~= nil or not out.h0ok
	if type(d.head) == "table" then
		local matches = d.head.snap == nil or d.head.snap == out.snap
		if not matches and type(d.head.snap) == "string" then
			local ok, snap = pcall(tw.web.snapshotTransfer.expand, d.head.snap)
			matches = ok and snap == out.snap
		end
		out.verified = d.head.h == out.hash and matches
	end
	out.ok = not out.outOfStep
	return s, out
end

tw.web.trust = trust
