-- The shape of a snapshot (1.5.0; docs/SESSION.md "The snapshot names its engine"): what
-- session.restore holds a snapshot to before any of it is used and before core/save puts
-- the rules' metatables back on it. A snapshot that came from someone else can be any JSON
-- at all; this refuses what the engine never writes, so a forged board cannot reach the
-- rules, the physics or the score sheet as something they cannot hold.
--
--   tw.web.shape.snapshot(d, strict) -> nil, or why (a sentence a client can show or log)
--
-- What it holds (each as the engine writes it):
--   v                  session.snapshotVersion (1)
--   engine             { name = "kubb-engine", match = this engine's major.minor } (since
--                      1.5.0): absent, as in every snapshot before 1.5, the snapshot is
--                      refused with a why that says to restore it on the engine that made
--                      it; another engine, or a match of another major.minor, likewise
--   every number       finite, anywhere (no NaN, no infinity), nested at most DEPTH deep and
--                      at most NODES values in all
--   throws             a whole number, 0 to MAX_THROWS
--   side, resignPending   "A", "B" or absent; lastThrower a string or absent
--   finish             a stamp session.stampOf keeps exactly, or absent
--   settle             counts 0 to 10; togo a round 1 to MAX_ROUNDS, commitments hex
--   opts               teams A and B of 1 to 6 players with names, cpu a list of sides
--   save.game          a phase the rules know; attacker and defender A and B, one each;
--                      turn 1 to MAX_TURNS; batons 0 to 6; the king; exactly the kubbs a
--                      game has (five a side, three in a Kid game: a1.., b1..), each with a
--                      known kind, half, place and pose, a base kubb in its own half (on
--                      the pitch, or in hand once knocked down: never out); the queues
--                      naming kubbs; a winner exactly when it is over
-- strict also refuses a top-level field the engine never writes (a client restoring a match
-- that came from outside passes it; a field a newer engine adds goes with its own version).
-- It cannot know that the match was played: only a rebuild from the log can
-- (session/trust).
import "core/tw"
import "core/save"
import "core/rules"

local shape = {}

shape.DEPTH = 24
shape.NODES = 200000
shape.MAX_THROWS = 10000   -- replay.MAX_ACTIONS: the most actions any host keeps
shape.MAX_TURNS = 2000     -- replay.MAX_TURNS
shape.MAX_ROUNDS = 1000

local function set(list)
	local s = {}
	for _, v in ipairs(list) do s[v] = true end
	return s
end

local TOP = set { "v", "engine", "opts", "save", "throws", "finish", "resignPending", "side", "lastThrower", "mem",
	"settle", "togo" }
local PHASES = set { "toss", "rethrow", "raise", "punish", "batons", "over" }
local WHERE = set { "pitch", "hand", "out", "punish" }
local KINDS = set { "base", "field" }
local SIDE = { A = true, B = true }

local function int(v, lo, hi)
	return type(v) == "number" and math.tointeger(v) ~= nil and v >= lo and v <= hi
end
local function intOr(v, lo, hi) return v == nil or int(v, lo, hi) end
local function sideOr(v) return v == nil or SIDE[v] == true end
local function tbl(v) return type(v) == "table" end

-- every number finite; depth and size bounded; keys strings or whole indexes
local function walk(v, depth, count)
	if depth > shape.DEPTH then return "nested too deep" end
	count[1] = count[1] + 1
	if count[1] > shape.NODES then return "too large" end
	local t = type(v)
	if t == "number" then
		if v ~= v or v == math.huge or v == -math.huge then return "a number that is not finite" end
		return nil
	end
	if t ~= "table" then return nil end
	for k, x in pairs(v) do
		if type(k) ~= "string" and not (type(k) == "number" and math.tointeger(k)) then return "a key that is not a name" end
		local why = walk(x, depth + 1, count)
		if why then return why end
	end
	return nil
end

local function pose(p)
	return tbl(p) and type(p.x) == "number" and type(p.y) == "number" and type(p.standing) == "boolean"
		and (p.angle == nil or type(p.angle) == "number")
		and (p.lean == nil or (tw.outcome.tune.inkastLean > 0 and not p.standing and not p.onTop
			and type(p.lean) == "number" and p.lean ~= 0 and math.abs(p.lean) < 1))
end

local function kubbList(list, kubbs, what)
	if list == nil then return nil end
	if not tbl(list) then return what .. " is not a list" end
	local seen = {}
	for _, id in ipairs(list) do
		if type(id) ~= "string" or not kubbs[id] then return what .. " names a kubb the game does not have" end
		if seen[id] then return what .. " names a kubb twice" end
		seen[id] = true
	end
	return nil
end

local function game(g)
	if not tbl(g) then return "no game" end
	if not PHASES[g.phase] then return "the game's phase is not one the rules know" end
	if not (SIDE[g.attacker] and SIDE[g.defender]) or g.attacker == g.defender then
		return "the attacker and defender are not one side each"
	end
	if not SIDE[g.first] then return "the first side is not A or B" end
	if not int(g.turn, 1, shape.MAX_TURNS) then return "the turn is out of range" end
	if not (int(g.batonsTotal, 0, 6) and int(g.batonsLeft, 0, 6) and intOr(g.batonIndex, 0, 6))
		or g.batonsLeft > g.batonsTotal then
		return "the batons are out of range"
	end
	if (g.phase == "over") ~= (g.winner ~= nil) then return "a winner exactly when the game is over" end
	if not sideOr(g.winner) then return "the winner is not A or B" end
	if g.phase == "over" and type(g.how) ~= "string" then return "a game over says how" end
	-- (2.1.1) one set of rules: a Kid game (2.1.0 and before) is not one this engine plays
	if g.rules ~= nil then return "not rules the engine knows" end
	if not tbl(g.king) or g.king.id ~= "king" or not pose(g.king.pose) or g.king.pose.lean then return "the king is not the king" end
	-- exactly the kubbs a game has: five a side, a1.. and b1..
	local per = #tw.pitch.baseX
	if not tbl(g.kubbs) or not tbl(g.ids) or #g.ids ~= 2 * per then return "not the kubbs a game has" end
	local n = 0
	for _ in pairs(g.kubbs) do n = n + 1 end
	if n ~= 2 * per then return "not the kubbs a game has" end
	local ids = {}
	for _, side in ipairs { "A", "B" } do
		for i = 1, per do ids[side:lower() .. i] = side end
	end
	local seen = {}
	for _, id in ipairs(g.ids) do
		if not ids[id] or seen[id] then return "not the kubbs a game has" end
		seen[id] = true
	end
	for id, k in pairs(g.kubbs) do
		if not ids[id] or not tbl(k) or k.id ~= id then return "a kubb that is not one of the game's" end
		if not KINDS[k.kind] then return "kubb " .. id .. " is of no kind the rules know" end
		if not SIDE[k.half] then return "kubb " .. id .. " is in no half" end
		if not WHERE[k.where] then return "kubb " .. id .. " is in no place the rules know" end
		if not pose(k.pose) then return "kubb " .. id .. " has no pose" end
		if k.pose.lean and k.kind ~= "field" then return "a lean on a base kubb" end
		if not intOr(k.thrown, 0, 1000) then return "kubb " .. id .. "'s throws are out of range" end
		-- a base kubb is on the pitch in its own half, or (knocked down this turn) in hand
		-- until the next turn makes it a field kubb; never out or a punishment kubb
		if k.kind == "base" and ((k.where ~= "pitch" and k.where ~= "hand") or k.half ~= ids[id]) then
			return "base kubb " .. id .. " is neither on its own half nor in hand"
		end
	end
	for _, side in ipairs { "A", "B" } do
		local why = kubbList(tbl(g.hand) and g.hand[side] or nil, g.kubbs, "a hand")
		if why then return why end
	end
	if not tbl(g.hand) then return "no hands" end
	for _, q in ipairs { "firstQueue", "rethrowQueue", "punishQueue" } do
		local why = kubbList(g[q], g.kubbs, q)
		if why then return why end
	end
	if g.current ~= nil and not g.kubbs[g.current] then return "the current kubb is not one of the game's" end
	if not tbl(g.teams) then return "the game has no teams" end
	for _, side in ipairs { "A", "B" } do
		local t = g.teams[side]
		if not tbl(t) or type(t.name) ~= "string" or not tbl(t.players) or #t.players < 1 or #t.players > 6 then
			return "side " .. side .. " is not a team of 1 to 6 players"
		end
		for _, p in ipairs(t.players) do
			if not tbl(p) or type(p.name) ~= "string" or type(p.id) ~= "string" then
				return "side " .. side .. " has a player with no name or id"
			end
		end
	end
	if g.sheet ~= nil and (not tbl(g.sheet) or not tbl(g.sheet.turns)) then return "the score sheet has no turns" end
	return nil
end

local function opts(o)
	if not tbl(o) then return "no options" end
	if type(o.seed) ~= "number" or not math.tointeger(o.seed) then return "the seed is not a whole number" end
	if o.cpu ~= nil then
		if not tbl(o.cpu) or #o.cpu > 2 then return "the computer's sides are not a list of sides" end
		for _, c in ipairs(o.cpu) do if not SIDE[c] then return "the computer's sides are not a list of sides" end end
	end
	if not tbl(o.teams) then return "the options have no teams" end
	for _, side in ipairs { "A", "B" } do
		local t = o.teams[side]
		if not tbl(t) or type(t.name) ~= "string" or not tbl(t.players) or #t.players < 1 or #t.players > 6 then
			return "side " .. side .. "'s options are not a team of 1 to 6 players"
		end
		for _, p in ipairs(t.players) do
			if not tbl(p) or type(p.name) ~= "string" then return "side " .. side .. "'s options have a player with no name" end
			if p.key ~= nil and (type(p.key) ~= "string" or #p.key > 64) then return "a player's key is not a key" end
		end
	end
	if not tbl(o.start) then return "the options have no start" end
	for _, k in ipairs { "togo", "togoBlind" } do
		if o[k] ~= nil and o[k] ~= true then return "the option " .. k .. " is not true or absent" end
	end
	if o.togoBlind and not o.togo then return "a blind throw to go with no throw to go" end
	return nil
end

local function stampSame(a)
	local st = tw.web.session.stampOf(a)
	if not st then return false end
	for k, v in pairs(a) do if st[k] ~= v then return false end end
	return true
end

function shape.validSeats(items, kubbs)
	if not tbl(items) then return false end
	for id, item in pairs(items) do
		if not tbl(item) then return false end
		local a = item.seatAnchor
		if a ~= nil then
			if not tw.world or tw.world.tune.seatHistory <= 0 then return false end
			if kubbs then
				if not kubbs[id] or item.standing ~= true then return false end
			elseif item.kind ~= "kubb" then return false end
			for _, k in ipairs{"x","y","z","qw","qx","qy","qz"} do
				if type(item[k]) ~= "number" or not (math.abs(item[k]) < math.huge) then return false end
			end
			if a ~= false then
				if not tbl(a) then return false end
				for k in pairs(a) do if k ~= "x" and k ~= "y" and k ~= "z" then return false end end
				for _, k in ipairs{"x","y","z"} do
					if type(a[k]) ~= "number" or not (math.abs(a[k]) < math.huge) then return false end
				end
				if not tw.world.validSeat(item, a) then return false end
			end
		end
	end
	return true
end

-- The ground end restricts the defender's choices. A saved game may
-- only assert a lean consistent with its actual, unseated body.
local function validLean(p, e)
	if not tbl(e) or e.standing or e.seatAnchor ~= nil then return false end
	for _, name in ipairs{"x","y","z","qw","qx","qy","qz"} do
		if type(e[name]) ~= "number" then return false end
	end
	local eps = tw.debris.tune.matchEps
	if math.abs(e.qw^2 + e.qx^2 + e.qy^2 + e.qz^2 - 1) > eps
		or e.ex ~= p.x or e.ey ~= p.y or math.abs(e.x-p.x) > eps or math.abs(e.y-p.y) > eps then return false end
	local q = tw.outcome.inkastPose("A",e)
	return q.lean and math.abs(p.lean-q.lean) < eps and math.cos((p.angle or 0)-q.angle) > 1-eps
end

function shape.snapshot(d, strict)
	local session = tw.web.session
	if not tbl(d) then return "not a snapshot" end
	if d.v ~= session.snapshotVersion then
		return "not a snapshot of this version (" .. tostring(session.snapshotVersion) .. ")"
	end
	local e = d.engine
	if e == nil then
		return "a snapshot from engine 1.4 or older (it names no engine); this engine is "
			.. tw.engine.version .. ": restore it on the engine that made it"
	end
	if not tbl(e) or type(e.name) ~= "string" or type(e.match) ~= "string" then
		return "a snapshot that does not name its engine"
	end
	if e.name ~= session.engineTag.name then
		return "a snapshot from another engine (" .. e.name:sub(1, 40) .. ")"
	end
	if e.match ~= session.matchEngine then
		return "a snapshot of an engine " .. e.match:sub(1, 12) .. " match; this engine (" .. tw.engine.version
			.. ") plays " .. session.matchEngine .. " matches: restore it on " .. e.match:sub(1, 12)
	end
	for k in pairs(e) do
		if k ~= "name" and k ~= "match" then return "the engine names more than its name and match" end
	end
	if strict then
		for k in pairs(d) do
			if not TOP[k] then return "a field the engine never writes: " .. tostring(k):sub(1, 40) end
		end
	end
	local why = walk(d, 0, { 0 })
	if why then return why end
	if not int(d.throws, 0, shape.MAX_THROWS) then return "the throws are out of range" end
	if not sideOr(d.side) then return "the side is not A or B" end
	if not sideOr(d.resignPending) then return "the resignation pending is not A or B" end
	if d.lastThrower ~= nil and (type(d.lastThrower) ~= "string" or #d.lastThrower > 64) then
		return "the last thrower is not a player's id"
	end
	if d.finish ~= nil and not stampSame(d.finish) then return "the finish is not a time stamp" end
	if d.mem ~= nil and not tbl(d.mem) then return "the aim memory is not an object" end
	if d.settle ~= nil then
		local s = d.settle
		if not tbl(s) then return "the settle is not an object" end
		for _, k in ipairs { "raised", "placed", "raiseTotal", "punishTotal" } do
			if not intOr(s[k], 0, 10) then return "the settle's counts are out of range" end
		end
	end
	if d.togo ~= nil then
		local t = d.togo
		if not tbl(t) or not int(t.round or 1, 1, shape.MAX_ROUNDS) then return "the throw to go's round is out of range" end
		for _, side in ipairs { "A", "B" } do
			local a = t[side]
			if a ~= nil and (not tbl(a) or a.type ~= "togo" or a.side ~= side) then
				return "the throw to go holds a baton that is not side " .. side .. "'s"
			end
		end
		if t.commits ~= nil then
			if not tbl(t.commits) then return "the commitments are not an object" end
			for k, c in pairs(t.commits) do
				if not SIDE[k] or not session.commitOk(c) then return "a commitment that is not one" end
			end
		end
	end
	why = opts(d.opts)
	if why then return why end
	local sv = d.save
	if not tbl(sv) or sv.v ~= tw.save.version then return "no saved match of this version" end
	why = game(sv.game)
	if why then return why end
	if tbl(sv.debris) and sv.debris.exact ~= nil and not shape.validSeats(sv.debris.exact, sv.game.kubbs) then
		return "invalid seat anchor in the saved pitch"
	end
	if sv.game.phase ~= "over" then
		for id, k in pairs(sv.game.kubbs) do
			if k.where == "pitch" and k.pose.lean and not validLean(k.pose,
				tbl(sv.debris) and sv.debris.exact and sv.debris.exact[id]) then
				return "invalid lean in the saved pitch"
			end
		end
	end
	return nil
end

tw.web = tw.web or {}
tw.web.shape = shape
