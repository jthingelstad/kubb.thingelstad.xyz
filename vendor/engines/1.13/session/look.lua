-- How the game looks, as one document a host can serve (since 1.13.12; Jamie, 2026-12-08:
-- "judiciously move those static definition items into data that we serve"): the scenes'
-- colours (core/palette) and the pieces' paint (core/wood: the kubb sets, the bare wood,
-- the king's crown, Camping's glow and Techno's light), so a client can be recoloured from
-- the web without a release, with what it bundles as the fallback (docs/SESSION.md "Look").
--
--   look.doc   {}          -> the look in force: { format, scenes, sets, pieces, hash }
--   look.make  { over }    -> { ok, why, look }: a look made from the bundled one with
--                             `over` (a part of a look, no hash) laid over it, checked and
--                             hashed; changes nothing (the web's build writes it)
--   look.check { look }    -> { ok, why, hash }: whether look.apply would take it; changes nothing
--   look.apply { look }    -> { ok, why, served, hash }: lays a served look over the bundled
--                             one; { look: null } or {} goes back to the bundled one
--
-- Paint only. Nothing in the physics, the rules, a snapshot, a hash or a replay reads
-- core/palette or core/wood's paint (tests/node/look.test.mjs plays golden matches under a
-- served look); the pieces' shapes, the scenes' surfaces, which sets a scene may use and the
-- ground are not in the document. A served look recolours what exists: it names only the
-- scenes and sets this engine has and only the keys each already has, and a detail or
-- emblem only of the kinds the renderers draw. Anything else, and the whole look is refused:
-- the look in force stays as it was, never part of one.
--
-- The document:
--   format  1
--   scenes  { <scene id> = core/palette's entry: ground, wood, stake, ink, kingMark, ... }
--   sets    { <set id> = core/wood's wood.sets entry: bands { { from, to, rgb } ... }, head,
--             detail, detailRgb, emblem, emblemRgb }
--   pieces  { wood, marsWood, crown, neon = { body, team = { A, B }, king, baton },
--             night = { kubb, king, baton, crown } }: wood.WOOD, MARS_WOOD, CROWN, neon, night
--   hash    FNV-1a 32 (8 hex digits) of the canonical JSON of the other fields (keys sorted,
--           no spaces, as the engine's encoder writes them), as names.words' is
--
-- Every colour is an integer 0 to 0xffffff; a key ending in Alpha, and `reflect`, a number
-- 0 to 1. A list of colours (1.13.13: a scene's scenery, the stars, an umbrella's panels) is
-- served whole, as many as the bundled one has. The few other values (Techno's gridEvery,
-- the flags noSpeck and mono) are not paint: a served look may carry them only as they are.
-- Since 1.13.13 a look must also keep every field line readable on the pitch under it
-- (palette.linesRead: 3:1, Mars's kept 2.8:1), as test_wood holds the bundled one to.
import "core/tw"
import "core/wood"
import "core/palette"
import "session/json"
import "session/fnv"

local json, wood, palette = tw.web.json, tw.wood, tw.palette
local object, mtype = json.object, math.type

local look = {}

look.FORMAT = 1
-- The most text look.apply and look.check read: the bundled look is about 7 KB.
look.TEXT_MAX = 64 * 1024
-- The most bands a set may have.
look.BANDS_MAX = 8
-- What a kubb's head band and the king may carry: the kinds the web's and the Apple apps'
-- renderers draw (src/render/world.js, KubbRenderer/Wood.swift). A new kind is a renderer
-- change first.
look.DETAILS = { stars = true, cross = true, wave = true, cheese = true }
look.EMBLEMS = { star = true, cross = true, northstar = true, cheese = true }

local function copy(v)
	if type(v) ~= "table" then return v end
	local out = {}
	for k, x in pairs(v) do out[k] = copy(x) end
	return out
end

-- A whole number as an integer, so a look that went through JavaScript (which writes 1.0
-- as 1) hashes the same.
local function num(v)
	if mtype(v) == "float" then return math.tointeger(v) or v end
	return v
end

-- A list of colours (1.13.13: the stars, an umbrella's panels): a table with keys 1 to n
-- and nothing else.
local function isList(t)
	if type(t) ~= "table" or t[1] == nil then return false end
	local n = 0
	for _ in pairs(t) do n = n + 1 end
	return n == #t
end

-- A look's table as JSON writes it: every table an object but the bands, a list of
-- { from, to, rgb }, and the lists of colours.
local function marked(v)
	if type(v) ~= "table" then return num(v) end
	if isList(v) then
		local list = {}
		for i, x in ipairs(v) do list[i] = num(x) end
		return list
	end
	local out = {}
	for k, x in pairs(v) do
		if k == "bands" then
			local bands = {}
			for i, b in ipairs(x) do bands[i] = { num(b[1]), num(b[2]), num(b[3]) } end
			out[k] = bands
		else
			out[k] = marked(x)
		end
	end
	return object(out)
end

-- The look as the engine's tables hold it now, without the hash.
local function current()
	return {
		format = look.FORMAT,
		scenes = copy(palette.scenes),
		sets = copy(wood.sets),
		pieces = {
			wood = wood.WOOD, marsWood = wood.MARS_WOOD, crown = wood.CROWN,
			neon = copy(wood.neon), night = copy(wood.night),
		},
	}
end

local function hashOf(doc)
	local body = {}
	for k, v in pairs(doc) do if k ~= "hash" then body[k] = v end end
	return tw.web.fnv(json.encode(marked(body)))
end

-- The bundled look, taken as the module loads (before any look.apply).
local BUNDLED = current()
local SERVED = nil -- { hash } of the served look in force, or nil

local function isObj(v)
	-- an object, or an empty table (json.decode reads {} as one)
	return type(v) == "table" and not json.isNull(v) and (next(v) == nil or not json.isArray(v))
end

local function isColour(v) return mtype(v) == "integer" and v >= 0 and v <= 0xffffff end
local function isFraction(v) return type(v) == "number" and v == v and v >= 0 and v <= 1 end

-- Lays `over` (a part of a look's table) on `base` (the bundled one's) by the bundled
-- one's shape: every key must be one base has; a colour stays a colour, an alpha an alpha,
-- and anything that is not paint must be what base has. Returns why it fails, or nil and
-- the merged table.
local function lay(base, over, path)
	if not isObj(over) then return path .. " is not an object" end
	local out = copy(base)
	for k, v in pairs(over) do
		if type(k) ~= "string" then return path .. " has a key that is not a name" end
		local b = base[k]
		local at = path .. "." .. k
		if b == nil then return "a key this engine does not have: " .. at end
		if isList(b) then
			-- a list of colours: all of it, as many as the bundled one has
			if not json.isArray(v) or #v ~= #b then
				return at .. " is not a list of " .. #b .. " colours"
			end
			local list = {}
			for i, x in ipairs(v) do
				if not isColour(x) then return at .. "[" .. i .. "] is not a colour (an integer 0 to 0xffffff)" end
				list[i] = x
			end
			out[k] = list
		elseif type(b) == "table" then
			local why, m = lay(b, v, at)
			if why then return why end
			out[k] = m
		elseif type(b) == "boolean" or (type(b) == "number" and k == "gridEvery") then
			if v ~= b then return at .. " is not paint: it must stay " .. tostring(b) end
		elseif k:match("Alpha$") or k == "reflect" then
			if not isFraction(v) then return at .. " is not a number from 0 to 1" end
			out[k] = v
		elseif mtype(b) == "integer" then
			if not isColour(v) then return at .. " is not a colour (an integer 0 to 0xffffff)" end
			out[k] = v
		else
			return at .. " cannot be served"
		end
	end
	return nil, out
end

local function laySet(id, base, over)
	local at = "sets." .. id
	if not isObj(over) then return at .. " is not an object" end
	local out = copy(base)
	for k, v in pairs(over) do
		local f = at .. "." .. tostring(k)
		if k == "bands" then
			if not json.isArray(v) or #v < 1 or #v > look.BANDS_MAX then
				return f .. " is not a list of 1 to " .. look.BANDS_MAX .. " bands"
			end
			local bands = {}
			for i, b in ipairs(v) do
				if not json.isArray(b) or #b ~= 3 or type(b[1]) ~= "number" or type(b[2]) ~= "number"
					or not (b[1] >= 0 and b[1] < b[2] and b[2] <= 1) or not isColour(b[3]) then
					return f .. "[" .. i .. "] is not { from, to, rgb } with 0 <= from < to <= 1"
				end
				bands[i] = { b[1], b[2], b[3] }
			end
			out.bands = bands
		elseif k == "head" or k == "detailRgb" or k == "emblemRgb" then
			if not isColour(v) then return f .. " is not a colour (an integer 0 to 0xffffff)" end
			out[k] = v
		elseif k == "detail" then
			if not look.DETAILS[v] then return f .. " is not a detail the renderers draw" end
			out[k] = v
		elseif k == "emblem" then
			if not look.EMBLEMS[v] then return f .. " is not an emblem the renderers draw" end
			out[k] = v
		else
			return "a key this engine does not have: " .. f
		end
	end
	return nil, out
end

local FIELDS = { format = true, scenes = true, sets = true, pieces = true, hash = true }

-- `over` laid on the bundled look: why it fails, or nil and the whole merged look (no hash).
local function merge(over)
	if not isObj(over) then return "not a look object" end
	for k in pairs(over) do
		if not FIELDS[k] then return "a field this engine does not know: " .. tostring(k) end
	end
	if over.format ~= nil and over.format ~= look.FORMAT then
		return "format " .. tostring(over.format) .. ", this engine reads " .. look.FORMAT
	end
	local out = copy(BUNDLED)
	if over.scenes ~= nil then
		if not isObj(over.scenes) then return "scenes is not an object" end
		for id, sc in pairs(over.scenes) do
			if BUNDLED.scenes[id] == nil then return "a scene this engine does not have: " .. tostring(id) end
			local why, m = lay(BUNDLED.scenes[id], sc, "scenes." .. id)
			if why then return why end
			out.scenes[id] = m
		end
	end
	if over.sets ~= nil then
		if not isObj(over.sets) then return "sets is not an object" end
		for id, s in pairs(over.sets) do
			if BUNDLED.sets[id] == nil then return "a set this engine does not paint: " .. tostring(id) end
			local why, m = laySet(id, BUNDLED.sets[id], s)
			if why then return why end
			out.sets[id] = m
		end
	end
	if over.pieces ~= nil then
		local why, m = lay(BUNDLED.pieces, over.pieces, "pieces")
		if why then return why end
		out.pieces = m
	end
	-- every field line still reads on its pitch (palette.linesRead; 1.13.13)
	for id, sc in pairs(out.scenes) do
		local why = palette.linesRead(id, sc.ground)
		if why then return why end
	end
	return nil, out
end

-- A served look (its text or the decoded object): why it is refused, or nil, the merged
-- look and its hash.
local function served(v)
	if type(v) == "string" then
		if #v > look.TEXT_MAX then return "the text is longer than " .. look.TEXT_MAX .. " bytes" end
		local ok, d = pcall(json.decode, v)
		if not ok then return "not JSON" end
		v = d
	end
	if not isObj(v) then return "not a look object" end
	if v.format == nil then return "no format" end
	if type(v.hash) ~= "string" or not v.hash:match("^%x%x%x%x%x%x%x%x$") then return "hash is not 8 hex digits" end
	local why, merged = merge(v)
	if why then return why end
	-- the hash is of the look as it came, each part in the shape the engine writes
	local sent = {}
	for k, x in pairs(v) do if k ~= "hash" then sent[k] = x end end
	if hashOf(sent) ~= v.hash then return "the hash does not match the look" end
	return nil, merged, hashOf(merged)
end

-- Puts a whole look in the engine's tables, where wood.paint, wood.palette, wood.sets and
-- wood.piece read it.
local function install(doc)
	for id, sc in pairs(doc.scenes) do palette.scenes[id] = copy(sc) end
	for id, s in pairs(doc.sets) do wood.sets[id] = copy(s) end
	local p = doc.pieces
	wood.WOOD, wood.MARS_WOOD, wood.CROWN = p.wood, p.marsWood, p.crown
	wood.neon, wood.night = copy(p.neon), copy(p.night)
end

local function withHash(doc)
	local out = marked(doc)
	out.hash = hashOf(doc)
	return out
end

local R = {}

-- The look in force (the bundled one until look.apply takes a served one), hashed.
function R.doc()
	return withHash(current())
end

-- A look made from the bundled one with `over` laid on it: for a host that serves a look
-- (the web's build). `over` is a part of a look with no hash ({} or nil: the bundled look).
function R.make(a)
	local over = a.over
	if over == nil or json.isNull(over) then over = {} end
	if type(over) == "string" then
		local ok, d = pcall(json.decode, over)
		if not ok then return object { ok = false, why = "not JSON", look = json.null } end
		over = d
	end
	if isObj(over) and over.hash ~= nil then
		return object { ok = false, why = "over has a hash: look.make writes it", look = json.null }
	end
	local why, merged = merge(over)
	if why then return object { ok = false, why = why, look = json.null } end
	return object { ok = true, why = json.null, look = withHash(merged) }
end

function R.check(a)
	local why, _, hash = served(a.look)
	return object { ok = why == nil, why = why or json.null, hash = hash or json.null }
end

local function inForce(ok, why)
	return object { ok = ok, why = why or json.null, served = SERVED ~= nil, hash = hashOf(current()) }
end

-- A served look laid over the bundled one (docs/SESSION.md "Look"): checked strictly, then
-- wood.palette, wood.sets and wood.piece answer with it. A second call replaces the first.
-- A look that fails changes nothing (the look in force stays). { look: null } or {} goes
-- back to the bundled look.
function R.apply(a)
	if a.look == nil or json.isNull(a.look) then
		install(BUNDLED)
		SERVED = nil
		return inForce(true)
	end
	local why, merged = served(a.look)
	if why then return inForce(false, why) end
	install(merged)
	SERVED = true
	return inForce(true)
end

look.calls = R

-- One call: its name (without "look."), its argument text. Returns the result text.
function look.call(name, argText)
	local f = R[name]
	if not f then error("unknown call look." .. tostring(name), 0) end
	local a = (argText and argText ~= "") and json.decode(argText) or {}
	if type(a) ~= "table" then error("look." .. name .. ": the argument is not an object", 0) end
	return json.encode(f(a))
end

tw.web.look = look
