-- A finished match's facts for badges (engine 2.1.0; docs/BADGES.md "The facts"): the match
-- played again from its log as a replay plays it (session/replay.lua), and from its score
-- sheet and its pieces each seat's facts, the ones badges are counted from. Every client
-- and the api get the same answer from the same inputs. Pure: no os.*, io.* or
-- math.random; the day the match was played is passed in.
--
--   badgefacts.of { setup | start, h0?, log, engine?, names?, checkCpu?, checkThrows?,
--                   date = "YYYY-MM-DD", where = "pitch" | "device", series? }
--     -> { ok = true, match = { ... }, seats = { <seat record>, ... } }
--     or { ok = false, why }
--
-- A seat record is what the api keeps for a signed-in seat (one a match): the match's own
-- facts and the seat's together, flat, so badges.count reads it as it is. The api adds its
-- own fields beside them (pitch, host, countries, accounts, opponents: docs/BADGES.md).
import "core/tw"
import "core/raising"
import "core/rect"
import "core/notation"
import "core/autothrow"
import "session/json"
import "session/session"
import "session/replay"
import "session/badges"

local json, session, replay, badges = tw.web.json, tw.web.session, tw.web.replay, tw.web.badges
local raising, rect, notation, autothrow = tw.raising, tw.rect, tw.notation, tw.autothrow

local badgefacts = {}

-- Two kubbs touch when their footprints, each grown by half this all round, overlap (m): a
-- gap of up to this across faces, a little more corner to corner. A tight drill.
badgefacts.TOUCH = 0.01
-- A comeback: the winner was this many baseline kubbs behind at some point.
badgefacts.BEHIND = 3

local BOT_RANK = { beginner = 1, club = 2, pro = 3 }

-- Every pair of `list`'s kubbs whose footprints are within TOUCH: the ids that touch one.
local function touching(list)
	local grown, out = {}, {}
	local g = badgefacts.TOUCH / 2
	for i, k in ipairs(list) do
		local r = raising.kubbRect(k.pose)
		grown[i] = rect.new(r.x, r.y, r.a, r.hl + g, r.hw + g)
	end
	for i = 1, #list do
		for j = i + 1, #list do
			if rect.overlap(grown[i], grown[j]) then out[list[i].id] = true; out[list[j].id] = true end
		end
	end
	return out
end
badgefacts.touching = touching

-- The turn's inkast as the batons begin: who threw in a kubb that touches another kubb
-- thrown in this turn. { [player id] = true }.
local function tightAt(g)
	local t = g.sheet.current
	if not t or #t.inkastOrder == 0 then return {} end
	local list = {}
	for _, k in ipairs(g:fieldKubbs(g.defender)) do
		if (k.thrown or 0) > 0 then list[#list + 1] = k end
	end
	local only = #t.inkastOrder == 1 and t.inkastOrder[1] or nil
	local hit, who = touching(list), {}
	for _, k in ipairs(list) do
		local pid = k.inkBy or only
		if hit[k.id] and pid then who[pid] = true end
	end
	return who
end

local function baseStanding(g, side) return #g:baseKubbs(side) end

local function seriesOf(sr)
	if type(sr) ~= "table" then return nil end
	local of = sr.of
	if math.type(of) ~= "integer" or (of ~= 3 and of ~= 5 and of ~= 7) or type(sr.games) ~= "table" then return nil end
	-- the series is decided by the game that first gives a side `need` wins; this match
	-- decided it only when that game is the last one played (a game after it decides nothing)
	local need, wins, played, decider = (of + 1) // 2, { A = 0, B = 0 }, 0, nil
	for _, e in ipairs(sr.games) do
		if type(e) == "table" and (e.win == "A" or e.win == "B") then
			played = played + 1
			if not decider then
				wins[e.win] = wins[e.win] + 1
				if wins[e.win] >= need then decider = played end
			end
		end
	end
	local winner = (wins.A >= need and "A") or (wins.B >= need and "B") or nil
	return { of = of, wins = wins, winner = winner, decidedNow = decider ~= nil and decider == played }
end

function badgefacts.of(d, verify)
	if type(d) ~= "table" then return { ok = false, why = "badges.facts: the argument is not an object" } end
	local season = badges.season(d.date)
	if not season then return { ok = false, why = "badges.facts: date is \"YYYY-MM-DD\", the day the match was played" } end
	if d.where ~= "pitch" and d.where ~= "device" then
		return { ok = false, why = "badges.facts: where is \"pitch\" or \"device\"" }
	end
	if verify then
		if type(d.snap) ~= "string" then return { ok = false, step = "snap" } end
		if d.start ~= nil and not session.startCheck(d.start) then return { ok = false, step = "start" } end
	end
	local ok, r = pcall(replay.new, { setup = d.setup, start = d.start, h0 = d.h0, log = d.log, engine = d.engine,
		names = verify and "check" or d.names, checkCpu = verify or d.checkCpu, checkThrows = verify or d.checkThrows,
		players = verify and d.players or nil, snap = verify and d.snap or nil }, true)
	if not ok then return { ok = false, why = tostring(r) } end
	if r.s.kind ~= "match" then return { ok = false, why = "badges.facts: not a match" } end

	-- played again, watching what only the pieces say: how far behind each side fell on
	-- the baseline, and each inkast's kubbs as its batons begin
	local behind = { A = 0, B = 0 }
	local tight = {}     -- [player id] = turns
	local looked = {}
	local function watch()
		local g = r.s.m.game
		for _, side in ipairs { "A", "B" } do
			local other = side == "A" and "B" or "A"
			local gap = baseStanding(g, other) - baseStanding(g, side)
			if gap > behind[side] then behind[side] = gap end
		end
		if g.phase == "batons" and g.batonIndex == 0 and not looked[g.turn] then
			looked[g.turn] = true
			for pid in pairs(tightAt(g)) do tight[pid] = (tight[pid] or 0) + 1 end
		end
	end
	watch()
	while not r:done() do
		r:step()
		watch()
	end
	local info = r:info()
	if verify then
		local step = info.refusedAt and "refused" or info.forged and "computer" or info.outOfBounds and "bounds"
			or info.differs and "hash" or not info.over and "not-over"
		if step then return { ok = false, step = step } end
		local canonical = r.canonical or r.s:snapshot()
		if d.snap ~= canonical then
			local expanded, text = pcall(tw.web.snapshotTransfer.expand, d.snap)
			if not expanded or text ~= canonical then return { ok = false, step = "snap" } end
		end
	end
	if info.refusedAt ~= nil then return { ok = false, why = "action " .. info.refusedAt .. " was refused" } end
	if info.differs then return { ok = false, why = "the log does not rebuild on this engine (a hash differs)" } end
	if info.forged then return { ok = false, why = "forged: " .. tostring(info.forgedWhy) } end
	if info.outOfBounds then return { ok = false, why = "out of bounds: " .. tostring(info.outOfBoundsWhy) } end
	if not info.over then return { ok = false, why = "the match is not over" } end

	local s = r.s
	local g = s.m.game
	local opts = s.opts

	-- each player's throws, from the sheet
	local per = {}
	local function P(pid)
		local x = per[pid]
		if not x then
			x = { throws = 0, field = 0, base = 0, doubles = 0, triples = 0, fieldPerThrow = {}, cleanTurns = 0 }
			per[pid] = x
		end
		return x
	end
	local firstBase, kingBy = nil, nil
	for n = 1, #g.sheet.turns do
		local t = g.sheet.turns[n]
		local threw, clean = {}, false
		for _, b in ipairs(t.batons) do
			local tok, pid = b.token, b.player
			if pid and tok ~= "X" and tok ~= "G" then
				local x = P(pid)
				threw[pid] = true
				x.throws = x.throws + 1
				if tok == "K" then
					kingBy, clean = pid, true
				elseif tok == "=" then
					clean = true
				elseif tok ~= "Z" then
					local f, bb = notation.batonParts(tok)
					x.field, x.base = x.field + f, x.base + bb
					if f > 0 then x.fieldPerThrow[f] = (x.fieldPerThrow[f] or 0) + 1 end
					if f == 2 then x.doubles = x.doubles + 1 elseif f >= 3 then x.triples = x.triples + 1 end
					if bb > 0 and not firstBase and tok:sub(-1) ~= "E" then firstBase = pid end
				end
			end
		end
		-- every kubb down with batons to spare: a king shot came in the turn
		if clean then
			for pid in pairs(threw) do P(pid).cleanTurns = P(pid).cleanTurns + 1 end
		end
	end

	-- who sat where: people and bots (a computer seat, or a side the computer plays whole)
	local seats, bots, people = {}, {}, { A = 0, B = 0 }
	local score = {}
	for _, side in ipairs { "A", "B" } do
		local wholeCpu = session.isCpu(s, side)
		score[side] = { base = 0, field = 0 }
		for i, p in ipairs(opts.teams[side].players) do
			local bot = wholeCpu or p.cpu == true
			local level = nil
			if bot then
				level = p.level or opts.computer or autothrow.tune.level
				bots[#bots + 1] = { side = side, level = level }
			else
				people[side] = people[side] + 1
			end
			seats[#seats + 1] = { side = side, i = i, pid = g.teams[side].players[i].id, name = p.name, key = p.key,
				bot = bot, level = level }
		end
	end
	local sr = seriesOf(d.series)
	local function bestBot(side)
		local best = nil
		for _, b in ipairs(bots) do
			if b.side == side and (not best or BOT_RANK[b.level] > BOT_RANK[best]) then best = b.level end
		end
		return best
	end
	local resigned = g.how == "resigned" and (g.winner == "A" and "B" or "A") or nil
	local match = {
		date = d.date, season = season, where = d.where,
		scene = opts.scene or tw.shared.lobby.OPTION_DEFAULTS.scene, surface = opts.surface,
		winner = g.winner, how = g.how, turns = g.turn, people = json.object(people),
		full = people.A == 6 and people.B == 6, bots = bots,
	}
	if sr then match.series = { of = sr.of, winner = sr.winner, decidedNow = sr.decidedNow } end

	local out = {}
	for _, st in ipairs(seats) do
		local x = per[st.pid] or P(st.pid)
		local sc = score[st.side]
		sc.base, sc.field = sc.base + x.base, sc.field + x.field
		local other = st.side == "A" and "B" or "A"
		local fpt = {}
		local most = 0
		for k in pairs(x.fieldPerThrow) do if k > most then most = k end end
		for k = 1, most do fpt[k] = x.fieldPerThrow[k] or 0 end
		local rec = {
			date = d.date, season = season, where = d.where, scene = match.scene, surface = match.surface,
			full = match.full, turns = g.turn, how = g.how,
			side = st.side, seat = st.i, name = st.name, key = st.key, bot = st.bot, level = st.level,
			result = g.winner == st.side and "won" or "lost", resigned = resigned == st.side,
			throws = x.throws, field = x.field, base = x.base, doubles = x.doubles, triples = x.triples,
			fieldPerThrow = fpt, firstBase = firstBase == st.pid, king = kingBy == st.pid,
			cleanTurns = x.cleanTurns, tightDrills = tight[st.pid] or 0,
			behind = behind[st.side], comeback = g.winner == st.side and behind[st.side] >= badgefacts.BEHIND,
			vsBot = bestBot(other),
		}
		if sr then
			rec.seriesOf = sr.of
			rec.seriesWon = sr.decidedNow and sr.winner == st.side
		end
		out[#out + 1] = rec
	end
	match.score = { A = score.A, B = score.B }
	return { ok = true, match = match, seats = out }
end

tw.web.badgefacts = badgefacts
