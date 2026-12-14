-- Generated names behind the session's door (docs/SESSION.md "Names", docs/NAMES.md):
-- kubbCall("names.<name>", argsJson) -> resultJson, for the web and the iPhone. Pure like
-- the core: the client passes a seed, and every draw comes from the engine's own seeded
-- stream (plan.rng), so the same seed gives the same name on every client.
--
--   names.roll    { kind, seed, keep? }          -> { text, parts }
--   names.step    { kind, parts, slot, dir? }    -> { text, parts, moved }
--   names.choices { kind, parts, slot }          -> { words }
--   names.make    { kind, parts }                -> { text, why }
--   names.valid   { kind, text }                 -> { ok, parts, default }
--   names.words   {}                             -> { version, hash, rules, max, lists, shapes, never, defaults }
--   names.all     { kind }                       -> { names }
--   names.extend  { words }                      -> { ok, why, served, version, hash, added }
--   names.check   { snap | replay | document, members? }
--                                                -> { what, allowed, names, ids, lines, refused, mismatches }
-- 2.1, the name builder's reels, themes and bots (docs/NAMES.md "Reels", "Themes", "Bots"):
--   names.parts    { kind, text | parts }                 -> { text, parts, reels }
--   names.spin     { kind, seed, parts?, lock?, theme?, surprise? }
--                                                         -> { text, parts, reels, spun }
--   names.themes   {}                                     -> { version, themes }
--   names.bot      { pitch, match, seat }                 -> { name, parts, king }
--   names.fallback { kind, text, scene? }                 -> { text, changed, typed }
-- 3.0.1, typed names (docs/NAMES.md section 13, core/typednames):
--   names.typed      { kind, text }                       -> { ok, text, why, generated }
--   names.typedRules {}                                   -> { rules, min, max, maxDigits, letters, ... }
-- 3.0.2, tags (docs/NAMES.md section 14, core/tags):
--   names.tag        { text }                             -> { ok, tag }
--   names.tagRules   {}                                   -> { prefix, alphabet, length }
-- 3.0.3, bot names (docs/NAMES.md section 15, core/botnames):
--   names.botName    { level, n? }                        -> { name }
--   names.botRules   {}                                   -> { word, levels, max, names }
-- and names.valid's `bot`.
-- names.step and names.choices take `whole = true` to offer the themes' words too.
--
-- parts is { shape, words = [word, ...] }: the shape's id (namegen.shapes) and a word per
-- slot, in order. slot is 0-based (a JSON array's index). A kind that is not "player" or
-- "team", a shape the kind does not have, a slot out of range or a seed that is not an
-- integer is an error ({"error": "..."}, as for every session call); a name that cannot be
-- made is not: its text comes back null.
--
-- Needs no session, tune or match: a client may call these before or without `new`.
import "core/tw"
import "core/namegen"
import "core/namewords"
import "core/typednames"
import "core/tags"
import "core/botnames"
import "core/pitchnames"
import "core/throwplan"
import "core/scenes"
import "session/json"
import "session/fnv"
import "pitch/lobby"
import "session/namecheck"

local namegen, words, plan, json, lobby = tw.namegen, tw.namewords, tw.plan, tw.web.json, tw.shared.lobby
local scenes = tw.scenes
local object, NULL = json.object, json.null

local names = {}

-- A refused argument, as {"error": "names.<call>: ..."} with no file and line in it.
local function check(ok, why)
	if not ok then error(why, 0) end
	return ok
end

-- The rules a name is checked by beyond its words, as a number: namegen.parse and
-- namegen.make's exact spacing, the length (max), the never pairs and a word that begins
-- with the one before it ("Pine Pinecones"). Bump it with any change to those rules, so a
-- check written outside Lua from names.words can tell it is out of date. The words
-- themselves are namewords.version.
names.RULES = 1

local LISTS = { "adjectives", "woods", "teams" }

-- The names the engine itself gives when there is no name ("Computer", "Team A",
-- "Player n"): session/namecheck holds them (it needs them and is imported here, never
-- the other way round), and a boundary takes them as well as generated names
-- (docs/NAMES.md section 6).
local DEFAULTS = tw.web.namecheck.DEFAULTS
local isDefault = {}
for _, s in ipairs(DEFAULTS) do isDefault[s] = true end
names.isDefault = tw.web.namecheck.isDefault

local function kindOf(call, a)
	local k = a.kind
	check(k == "player" or k == "team", call .. ": kind is \"player\" or \"team\"")
	return k
end

local function shapeOf(kind, id)
	for _, s in ipairs(namegen.shapes(kind)) do
		if s.id == id then return s end
	end
end

-- Every word of a list, classic and themed (namegen.words); never is its own list.
local function wordsOf(list)
	if list == "never" then return words.never end
	return namegen.words(list)
end

local function setOf(list)
	local s = {}
	for _, w in ipairs(wordsOf(list)) do s[w] = true end
	return s
end
local SETS = {}
for _, list in ipairs(LISTS) do SETS[list] = setOf(list) end

-- JSON parts { shape, words = [...] } -> namegen's { shape = id, [i] = word }. Words that are
-- not strings are left out (an open slot).
local function partsIn(call, kind, p, need)
	check(type(p) == "table", call .. ": parts is { shape, words }")
	local shape = shapeOf(kind, p.shape)
	check(shape, call .. ": " .. kind .. " has no shape " .. tostring(p.shape))
	local ws = p.words
	check(ws == nil or type(ws) == "table", call .. ": parts.words is a list")
	local out = { shape = shape.id }
	for i = 1, #shape.slots do
		local w = ws and ws[i]
		if type(w) == "string" then out[i] = w end
		if need then check(out[i], call .. ": parts.words needs a word for each of the shape's " .. #shape.slots .. " slots") end
	end
	return out, shape
end

local function partsOut(kind, p)
	local shape = shapeOf(kind, p.shape)
	local ws = {}
	for i = 1, #shape.slots do ws[i] = p[i] end
	return object { shape = p.shape, words = ws }
end

-- 0-based slot -> 1-based index into the shape's slots.
local function slotOf(call, shape, a)
	local s = a.slot
	check(math.type(s) == "integer" or (type(s) == "number" and s == math.floor(s)), call .. ": slot is a whole number")
	s = math.tointeger(s)
	check(s >= 0 and s < #shape.slots, call .. ": slot " .. s .. " is not one of the shape's 0 to " .. (#shape.slots - 1))
	return s + 1
end

-- The client's seed as plan.rng's stream, and namegen's draw from it: rand(n) is 1..n.
local function draw(call, seed)
	check(type(seed) == "number" and seed == math.floor(seed) and math.abs(seed) < 2 ^ 53,
		call .. ": seed is a whole number")
	local r = plan.rng(seed)
	return function(n)
		local k = math.floor(r.next() * n) + 1
		if k > n then k = n end
		return k
	end
end

local R = {}

-- A name from the client's seed, from the classic words (namegen.roll; names.spin draws the
-- themes' words too). keep = { shape, words = [word | null, ...] }: the locked
-- slots (a lock keeps the shape too; keep = { shape } alone picks the shape and draws every
-- word). A kept word that is not in its slot's list, a word taken out for safety or a
-- typo, is drawn again like an open slot. { text, parts }, or text and parts null when the
-- kept words leave no name (which a name the engine made never does).
function R.roll(a)
	local kind = kindOf("names.roll", a)
	local rand = draw("names.roll", a.seed)
	local keep
	if a.keep ~= nil then
		local shape
		keep, shape = partsIn("names.roll", kind, a.keep)
		for i, list in ipairs(shape.slots) do
			if keep[i] and not SETS[list][keep[i]] then keep[i] = nil end
		end
	end
	local text, parts = namegen.roll(kind, rand, keep)
	if not text then return object { text = NULL, parts = NULL } end
	return object { text = text, parts = partsOut(kind, parts) }
end

-- The next word in one slot that makes a name with the others (dir 1, the default, or
-- -1), round the list: a picker's arrows or a crank. { text, parts, moved }; moved is
-- false, with the parts as they came, when no other word fits.
function R.step(a)
	local kind = kindOf("names.step", a)
	local parts, shape = partsIn("names.step", kind, a.parts, true)
	local i = slotOf("names.step", shape, a)
	local dir = a.dir
	check(dir == nil or dir == 1 or dir == -1, "names.step: dir is 1 or -1")
	local text, next = namegen.step(kind, parts, i, dir or 1, a.whole == true)
	if not text then
		local same = namegen.make(kind, parts)
		return object { text = same or NULL, parts = partsOut(kind, parts), moved = false }
	end
	return object { text = text, parts = partsOut(kind, next), moved = true }
end

-- Every word slot `slot` can take with the other slots as they are, in the list's order
-- (step's order): what a wheel or a list picker offers. { words }. whole = true (2.1) offers
-- the themes' words too, after the classic words.
function R.choices(a)
	local kind = kindOf("names.choices", a)
	local parts, shape = partsIn("names.choices", kind, a.parts)
	local i = slotOf("names.choices", shape, a)
	for j = 1, #shape.slots do
		check(j == i or parts[j], "names.choices: parts.words needs a word for every other slot")
	end
	local out = {}
	for _, w in ipairs(a.whole == true and wordsOf(shape.slots[i]) or words[shape.slots[i]]) do
		parts[i] = w
		if namegen.make(kind, parts) then out[#out + 1] = w end
	end
	return object { words = out }
end

-- The text for parts, or text null and why: "word" (a word not in its slot's list, or
-- missing), "long", "never" or "repeat" (namegen.make). { text, why }.
function R.make(a)
	local kind = kindOf("names.make", a)
	local parts = partsIn("names.make", kind, a.parts)
	local text, why = namegen.make(kind, parts)
	return object { text = text or NULL, why = why or NULL }
end

-- Is `text` a generated name of this kind? { ok, parts, default }: ok and its parts when it
-- is (namegen.valid, exactly); default when it is one of the engine's own names for no name
-- ("Computer", "Team A", "Player 2"; names.words' defaults), which a boundary also takes.
-- A client deciding whether its own kept name is still good reads `ok` alone.
-- bot (3.0.3): it is a bot name ("Club Bot", core/botnames), which a boundary takes only
-- where the name belongs to a computer (docs/NAMES.md section 15); ok stays false for it.
function R.valid(a)
	local kind = kindOf("names.valid", a)
	local parts = namegen.parse(kind, a.text)
	return object {
		ok = parts ~= nil,
		parts = parts and partsOut(kind, parts) or NULL,
		default = type(a.text) == "string" and isDefault[a.text] == true,
		bot = tw.botnames.valid(a.text),
	}
end

-- The shapes as names.words writes them.
local function shapesOut()
	local shapes = object {}
	for _, kind in ipairs(namegen.KINDS) do
		local out = {}
		for i, s in ipairs(namegen.shapes(kind)) do
			out[i] = object { id = s.id, prefix = s.prefix or NULL, slots = { table.unpack(s.slots) } }
		end
		shapes[kind] = out
	end
	return shapes
end

-- names.words' fields but the hash, for these lists and never names and this engine's
-- rules, length, shapes and defaults; and its hash.
local function catalogue(version, lists, never)
	local ls = object {}
	for _, list in ipairs(LISTS) do ls[list] = { table.unpack(lists[list]) } end
	local w = object {
		version = version,
		rules = names.RULES,
		max = object { player = namegen.max.player, team = namegen.max.team },
		lists = ls,
		shapes = shapesOut(),
		never = { table.unpack(never) },
		defaults = { table.unpack(DEFAULTS) },
	}
	return w, tw.web.fnv(json.encode(w))
end

-- Everything a check outside Lua needs to give valid's answer (docs/NAMES.md section 6),
-- built once: the lists, the shapes, the never pairs, the length, the rules number, the
-- defaults, and `hash`, FNV-1a 32 (8 hex digits) of the canonical JSON of every other
-- field (keys sorted, no spaces: the engine's encoder, or JSON.stringify of the keys in
-- sorted order), so two ends compare one string to know they hold the same words.
-- Always the bundled words: names.extend's words are never offered here.
local WORDS
function R.words()
	if WORDS then return WORDS end
	local lists = {}
	for _, list in ipairs(LISTS) do lists[list] = wordsOf(list) end
	local w, hash = catalogue(words.version, lists, words.never)
	w.hash = hash
	WORDS = w
	return w
end

-- The words a host gave (names.extend) and took: { version, hash, added }, or nil.
local SERVED = nil

-- The most text names.extend reads: the bundled names.words is about 5 KB.
names.EXTEND_TEXT_MAX = 256 * 1024

local FIELDS = { "version", "rules", "max", "lists", "shapes", "never", "defaults", "hash" }

-- A newer release's names.words, held to this engine's: why it is refused, or nil and the
-- words it adds { [list] = { word, ... } } and the never names it adds.
local function served(w)
	if type(w) == "string" then
		if #w > names.EXTEND_TEXT_MAX then return "the text is longer than " .. names.EXTEND_TEXT_MAX .. " bytes" end
		local ok, v = pcall(json.decode, w)
		if not ok then return "not JSON" end
		w = v
	end
	if not json.isObject(w) then return "not a names.words object" end
	local known = {}
	for _, k in ipairs(FIELDS) do
		known[k] = true
		if w[k] == nil then return "no " .. k end
	end
	for k in pairs(w) do
		if not known[k] then return "a field this engine does not know: " .. tostring(k) end
	end
	if w.rules ~= names.RULES then return "rules " .. tostring(w.rules) .. ", this engine checks by " .. names.RULES end
	if math.type(w.version) ~= "integer" then return "version is not a whole number" end
	if w.version < words.version then return "older words than this engine's" end
	if not json.isObject(w.max) or w.max.player ~= namegen.max.player or w.max.team ~= namegen.max.team then
		return "another longest name"
	end
	local function same(a, b)
		local ok, ta = pcall(json.encode, a)
		return ok and ta == json.encode(b)
	end
	if not json.isObject(w.shapes) then return "other shapes" end
	local shapes = object {}
	for k, list in pairs(w.shapes) do
		if type(k) ~= "string" or not json.isArray(list) then return "other shapes" end
		local out = {}
		for i, sh in ipairs(list) do
			if not json.isObject(sh) then return "other shapes" end
			out[i] = object { id = sh.id, prefix = sh.prefix == nil and NULL or sh.prefix, slots = sh.slots }
		end
		shapes[k] = out
	end
	if not same(shapes, shapesOut()) then return "other shapes" end
	if not same(w.defaults, DEFAULTS) then return "other defaults" end
	if not json.isObject(w.lists) then return "lists is not an object" end
	for k in pairs(w.lists) do
		if not SETS[k] then return "a list this engine does not have: " .. tostring(k) end
	end
	local add = {}
	for _, list in ipairs(LISTS) do
		local ws = w.lists[list]
		if not json.isArray(ws) then return list .. " is not a list" end
		if #ws > #wordsOf(list) + namegen.EXTEND_MAX.words then return list .. " is too long" end
		local seen = {}
		add[list] = {}
		for _, x in ipairs(ws) do
			if type(x) ~= "string" then return list .. " holds something that is not a word" end
			if seen[x] then return list .. " holds a word twice" end
			seen[x] = true
			if not SETS[list][x] then add[list][#add[list] + 1] = x end
		end
		for _, x in ipairs(wordsOf(list)) do
			if not seen[x] then return list .. " leaves out a word this engine has" end
		end
	end
	local never = w.never
	if not json.isArray(never) then return "never is not a list" end
	if #never > #words.never + namegen.EXTEND_MAX.never then return "never is too long" end
	local mine, seen, addNever = setOf("never"), {}, {}
	for _, x in ipairs(never) do
		if type(x) ~= "string" then return "never holds something that is not a name" end
		seen[x] = true
		if not mine[x] then addNever[#addNever + 1] = x end
	end
	for _, x in ipairs(words.never) do
		if not seen[x] then return "never leaves out a name this engine never makes" end
	end
	if type(w.hash) ~= "string" or not w.hash:match("^%x%x%x%x%x%x%x%x$") then return "hash is not 8 hex digits" end
	local _, hash = catalogue(w.version, w.lists, never)
	if hash ~= w.hash then return "the hash does not match the words" end
	return nil, add, addNever, hash, w.version
end

local function servedOut(ok, why)
	local base = R.words()
	return object {
		ok = ok,
		why = why or NULL,
		version = SERVED and SERVED.version or base.version,
		hash = SERVED and SERVED.hash or base.hash,
		served = SERVED ~= nil,
		added = SERVED and SERVED.added or object { adjectives = 0, woods = 0, teams = 0, never = 0 },
	}
end

-- A host's words from a newer release (docs/NAMES.md "Words from the host"): `words` is that
-- release's names.words, its text or the decoded object, as the web serves it. Checked
-- strictly against this engine's (the same rules, longest name, shapes and defaults; every
-- bundled word and never name kept; the added words letters only, in one list; its hash);
-- then names.valid, names.make and names.check also take names made from the added words,
-- and nothing else changes: roll, step, choices and all still draw from the bundled lists.
-- A second call replaces the first. Words that fail change nothing (the words taken before
-- stay). { words: null } or {} goes back to the bundled words.
-- { ok, why, served, version, hash, added }: version and hash of the words the checks use.
function R.extend(a)
	if a.words == nil or json.isNull(a.words) then
		namegen.extend(nil)
		SERVED = nil
		return servedOut(true)
	end
	local why, add, never, hash, version = served(a.words)
	if why then return servedOut(false, why) end
	local ok, counts = namegen.extend(add, never)
	if not ok then return servedOut(false, counts) end
	SERVED = { version = version, hash = hash, added = object(counts) }
	return servedOut(true)
end

-- Every name of a kind, sorted (namegen.all): for a client measuring its widest name in its
-- own font, at build time or once, not on every screen. { names }.
local ALL = {}
function R.all(a)
	local kind = kindOf("names.all", a)
	ALL[kind] = ALL[kind] or object { names = namegen.all(kind) }
	return ALL[kind]
end

-- Every name a match from outside could show, and whether each passes (session/namecheck,
-- docs/SESSION.md "Names"): exactly one of
--   { snap }                 a match snapshot, as its text or as the decoded object
--   { replay }               a replay or kept match ({ setup | start, log, snap?, players? })
--   { document, members? }   a pitch's document, and the pitch's members [{ id, me }]
-- -> { what, allowed, names, ids, lines, refused, mismatches }. Changes nothing.
function R.check(a)
	local nc = tw.web.namecheck
	local given = {}
	for _, k in ipairs { "snap", "replay", "document" } do
		if a[k] ~= nil and not json.isNull(a[k]) then given[#given + 1] = k end
	end
	check(#given == 1, "names.check: exactly one of snap, replay or document")
	local k = given[1]
	if k == "snap" then return nc.snapshot(a.snap) end
	if k == "replay" then return nc.replay(a.replay) end
	return nc.document(a.document, a.members)
end

-- 2.1: the name builder's reels, the themes, bots and the classic fallback.

-- A name's reels, as the builder shows them: the shape's literal ("The") as a reel of its
-- own that is not spun by itself, then a reel per slot: { word, list, slot (0-based),
-- themes = [theme id, ...], classic }; the literal's list and slot are null.
local function reelsOf(kind, p)
	local shape = shapeOf(kind, p.shape)
	local out = {}
	if shape.prefix then
		out[1] = object { word = shape.prefix, list = NULL, slot = NULL, themes = {}, classic = true }
	end
	for i, list in ipairs(shape.slots) do
		out[#out + 1] = object {
			word = p[i], list = list, slot = i - 1,
			themes = namegen.themesOf(list, p[i]),
			classic = namegen.isClassic(list, p[i]),
		}
	end
	return out
end

-- A name as the builder's reels: { text, parts, reels }. Give `text` (a name of this kind)
-- or `parts` (made with names.make's rules); text, parts and reels are null when it is not
-- a name.
function R.parts(a)
	local kind = kindOf("names.parts", a)
	local parts
	if a.text ~= nil then
		check(type(a.text) == "string", "names.parts: text is a string")
		parts = namegen.parse(kind, a.text)
	else
		check(a.parts ~= nil, "names.parts: text or parts")
		parts = partsIn("names.parts", kind, a.parts)
		if not namegen.make(kind, parts) then parts = nil end
	end
	if not parts then return object { text = NULL, parts = NULL, reels = NULL } end
	return object { text = namegen.make(kind, parts), parts = partsOut(kind, parts), reels = reelsOf(kind, parts) }
end

-- A spin of the reels (namegen.spin) from the client's seed. parts: the name the reels show
-- now (its shape is kept; leave it out for a new name); lock: the 0-based slots to hold;
-- theme: a theme's id (names.themes), whose words the open slots draw where they can;
-- surprise: a whole new name of any shape, nothing held. A held word that is not a word of
-- its list is drawn again. { text, parts, reels, spun }: spun is the 0-based slots whose
-- word changed (every slot for a new name); text, parts and reels null and spun empty when
-- the held words leave no name.
function R.spin(a)
	local kind = kindOf("names.spin", a)
	local rand = draw("names.spin", a.seed)
	local parts, shape
	if a.parts ~= nil and not json.isNull(a.parts) then parts, shape = partsIn("names.spin", kind, a.parts) end
	local lock = {}
	if a.lock ~= nil and not json.isNull(a.lock) then
		check(type(a.lock) == "table", "names.spin: lock is a list of slots")
		check(shape, "names.spin: lock needs parts")
		for _, s in ipairs(a.lock) do
			lock[#lock + 1] = slotOf("names.spin", shape, { slot = s })
		end
	end
	local theme = a.theme
	if theme ~= nil and not json.isNull(theme) then
		check(type(theme) == "string" and namegen.theme(theme), "names.spin: no theme " .. tostring(theme))
	else
		theme = nil
	end
	local text, out = namegen.spin(kind, rand, parts, lock, { theme = theme, surprise = a.surprise == true })
	if not text then return object { text = NULL, parts = NULL, reels = NULL, spun = {} } end
	local spun = {}
	local same = parts and parts.shape == out.shape
	for i = 1, #shapeOf(kind, out.shape).slots do
		if not (same and parts[i] == out[i]) then spun[#spun + 1] = i - 1 end
	end
	return object { text = text, parts = partsOut(kind, out), reels = reelsOf(kind, out), spun = spun }
end

-- The themes, for the builder: { version, themes = [{ id, name, lists = { adjectives,
-- woods, teams } }] }, every list present (empty where the theme has none), each word as
-- it is in its list. Built once.
local THEMES
function R.themes()
	if THEMES then return THEMES end
	local out = {}
	for i, t in ipairs(namegen.themes()) do
		local ls = object {}
		for _, list in ipairs(LISTS) do ls[list] = { table.unpack(t[list] or {}) } end
		out[i] = object { id = t.id, name = t.name, lists = ls }
	end
	THEMES = object { version = words.version, themes = out }
	return THEMES
end

-- Every player name, sorted, built once: the bots' draw.
local PLAYERS
local function players()
	PLAYERS = PLAYERS or namegen.all("player")
	return PLAYERS
end

local function gcd(x, y)
	while y ~= 0 do x, y = y, x % y end
	return x
end

-- A house pitch's bot (docs/NAMES.md "Bots"; the plan's "Rotating bots", Jamie, 2026-12-08):
-- a generated player name and one of the nine kings (a scene's id, core/scenes), from the
-- pitch's code, the match's number and the seat (1 to lobby.SEAT_MAX, or its id "cpu:n"),
-- with no draw of its own, so every client and the replay give the same bot. The names are
-- every player name (namegen.all, themed words too) walked with a step that shares no
-- factor with their count, so within a match no two seats share a name, and no bot of one
-- match has the name of any bot of the match before or after it; the king moves on four
-- scenes a match, so a seat's king changes every match too. { name, parts, king }.
function R.bot(a)
	local code = a.pitch
	check(type(code) == "string" and #code > 0 and #code <= 64, "names.bot: pitch is its code")
	local m = a.match
	check(math.type(m) == "integer" or (type(m) == "number" and m == math.floor(m)), "names.bot: match is a whole number")
	m = math.tointeger(m)
	check(m >= 0 and m < 2 ^ 31, "names.bot: match is 0 or more")
	local seat = a.seat
	if type(seat) == "string" then seat = tonumber(seat:match("^cpu:(%d+)$")) end
	check(math.type(seat) == "integer" or (type(seat) == "number" and seat == math.floor(seat)),
		"names.bot: seat is a whole number or a seat's id")
	seat = math.tointeger(seat)
	check(seat >= 1 and seat <= lobby.SEAT_MAX, "names.bot: seat is 1 to " .. lobby.SEAT_MAX)
	local all = players()
	local n = #all
	local h = tonumber(tw.web.fnv("bot|" .. code), 16)
	local step = tonumber(tw.web.fnv("step|" .. code), 16) % n
	if step < 1 then step = 1 end
	while gcd(step, n) ~= 1 do step = step % n + 1 end
	local name = all[(h + (m * (lobby.SEAT_MAX + 1) + seat) * step) % n + 1]
	local kings = scenes.list
	local king = kings[(tonumber(tw.web.fnv("king|" .. code), 16) + m * 4 + seat) % #kings + 1].id
	return object { name = name, parts = partsOut("player", namegen.parse("player", name)), king = king }
end

-- Every player name in classic words alone, sorted, built once: a typed name's fallback.
local CLASSIC
local function classicPlayers()
	if CLASSIC then return CLASSIC end
	CLASSIC = {}
	for _, n in ipairs(namegen.all("player")) do
		local p = namegen.parse("player", n)
		local classic = true
		for i, list in ipairs(shapeOf("player", p.shape).slots) do
			classic = classic and namegen.isClassic(list, p[i])
		end
		if classic then CLASSIC[#CLASSIC + 1] = n end
	end
	return CLASSIC
end

-- The name an older engine takes for this one (docs/NAMES.md "Themes", "Older clients",
-- section 13), the same on every client:
--   * a generated player or team name: the same name in classic words alone. Each word that
--     is only a theme's is put in place by a classic word of its list (from the word's
--     FNV-1a, stepping on until the name can be made), so an engine that has only the
--     classic words (1.13.10, the App Store's 2.0, takes no served words) takes the name.
--   * (3.0.1) a typed player name (names.typed): a classic player name, from the typed
--     text's FNV-1a, so 1.13 and 2.1 (which take generated names alone) take it.
--   * (3.0.1) kind "pitch": a made pitch name as it is; a typed one, a made name of `scene`
--     (a scene with pitch names; else every scene's), from the text's FNV-1a, for a pitch on
--     2.1, whose engine takes made pitch names alone. A house pitch's name as it is.
-- { text, changed, typed }; text null when `text` is none of those (and a team name is never
-- typed).
function R.fallback(a)
	if a.kind == "pitch" then
		if tw.pitchnames.parse(a.text) then return object { text = a.text, changed = false, typed = false } end
		if not tw.typednames.valid("pitch", a.text) then return object { text = NULL, changed = false, typed = false } end
		local scene = a.scene
		if scene ~= nil and not json.isNull(scene) then
			check(type(scene) == "string", "names.fallback: scene is a scene's id")
		end
		local all = tw.pitchnames.all(type(scene) == "string" and tw.pitchnames.lists[scene] and scene or nil)
		local at = tonumber(tw.web.fnv("pitch|" .. a.text), 16) % #all
		return object { text = all[at + 1], changed = true, typed = true }
	end
	local kind = kindOf("names.fallback", a)
	local parts = namegen.parse(kind, a.text)
	if not parts then
		if kind == "player" and tw.typednames.valid("player", a.text) then
			local all = classicPlayers()
			local at = tonumber(tw.web.fnv("typed|" .. a.text), 16) % #all
			return object { text = all[at + 1], changed = true, typed = true }
		end
		return object { text = NULL, changed = false, typed = false }
	end
	local shape = shapeOf(kind, parts.shape)
	local changed = false
	for i, list in ipairs(shape.slots) do
		if not namegen.isClassic(list, parts[i]) then
			changed = true
			local ws = words[list]
			local at = tonumber(tw.web.fnv(parts[i]), 16) % #ws
			local found = false
			for k = 0, #ws - 1 do
				local try = {}
				for j = 1, #shape.slots do try[j] = parts[j] end
				try.shape = parts.shape
				try[i] = ws[(at + k) % #ws + 1]
				if namegen.make(kind, try) then parts[i] = try[i] found = true break end
			end
			if not found then return object { text = NULL, changed = true, typed = false } end
		end
	end
	return object { text = namegen.make(kind, parts), changed = changed, typed = false }
end

-- 3.0.1: typed names (docs/NAMES.md section 13, core/typednames).

-- A name a person typed, held to the shape every part of the game keeps: kind "player" (a
-- signed-in player's own name) or "pitch" (a pitch its maker names). text is the name in its
-- clean form (white space made one space and trimmed, curly apostrophes and dashes made
-- plain), the form to check, keep and send; null when it is not UTF-8 text. ok and why
-- (a code of names.typedRules' why, null when ok) are for that clean text. generated: it is
-- a name the engine makes of the kind (a player's name, or a scene's or a house pitch's),
-- which passes every check whatever ok says. Only the shape: the api judges the words.
-- { ok, text, why, generated }.
function R.typed(a)
	local kind = a.kind
	check(kind == "player" or kind == "pitch", "names.typed: kind is \"player\" or \"pitch\"")
	local text = tw.typednames.clean(a.text)
	if not text then return object { ok = false, text = NULL, why = "text", generated = false } end
	local ok, why = tw.typednames.check(kind, text)
	local generated = (kind == "player" and namegen.parse("player", text) ~= nil)
		or (kind == "pitch" and tw.pitchnames.parse(text) ~= nil)
	return object { ok = ok, text = text, why = why or NULL, generated = generated }
end

-- The rules names.typed holds a name to, as data, for a check written outside Lua (the api,
-- the pitch server): core/typednames.rules(). Built once.
local TYPED
function R.typedRules()
	if TYPED then return TYPED end
	local r = tw.typednames.rules()
	local function pairsOut(list)
		local out = {}
		for i, p in ipairs(list) do out[i] = { p[1], p[2] } end
		return out
	end
	TYPED = object {
		rules = r.rules, kinds = r.kinds, min = r.min, max = r.max, maxDigits = r.maxDigits,
		letters = pairsOut(r.letters), digits = pairsOut(r.digits), punctuation = r.punctuation,
		fold = pairsOut(r.fold), botWords = r.botWords, staffWords = r.staffWords, gameRuns = r.gameRuns,
		linkRuns = r.linkRuns, why = r.why, house = object(r.house), never = r.never,
		defaults = { table.unpack(DEFAULTS) },
	}
	return TYPED
end

-- 3.0.2: tags (docs/NAMES.md section 14, core/tags).

-- A player's or a pitch's tag checked: "#" and 8 characters of the alphabet, given with or
-- without the "#" and in any case. tag is its one form ("#" and capitals), null when the
-- text is not a tag. The api makes tags and keeps them unique; this checks the form alone.
-- { ok, tag }.
function R.tag(a)
	local t = tw.tags.check(a.text)
	return object { ok = t ~= nil, tag = t or NULL }
end

-- The form names.tag holds a tag to, as data, for a check or a maker written outside Lua
-- (the api, the pitch server, the JavaScript and Swift clients).
function R.tagRules()
	return object { prefix = tw.tags.PREFIX, alphabet = tw.tags.ALPHABET, length = tw.tags.LENGTH }
end

-- 3.0.3: bot names (docs/NAMES.md section 15, core/botnames).

-- A computer player's name: its level's word and "Bot", numbered from the second of a level
-- on a side ("Club Bot", "Club Bot 2"). level is beginner, club or pro; n 1 (the default) to
-- max. The pitch's lineup names a seat this way itself; a client calls this for a match it
-- makes without a pitch (the solo card's computer side). { name }.
function R.botName(a)
	local level = a.level
	check(tw.botnames.WORDS[level] ~= nil, "names.botName: level is \"beginner\", \"club\" or \"pro\"")
	local n = a.n
	if rawequal(n, NULL) then n = nil end
	check(n == nil or (type(n) == "number" and n == math.floor(n) and n >= 1 and n <= tw.botnames.MAX),
		"names.botName: n is a whole number from 1 to " .. tw.botnames.MAX)
	return object { name = tw.botnames.name(level, n) }
end

-- The bot names as data, for a check written outside Lua (the pitch server's START check):
-- the word, each level and its word, the highest number and every name. { word, levels =
-- [{ level, word }], max, names }.
function R.botRules()
	local levels = {}
	for i, l in ipairs(tw.botnames.LEVELS) do levels[i] = object { level = l, word = tw.botnames.WORDS[l] } end
	return object { word = tw.botnames.WORD, levels = levels, max = tw.botnames.MAX, names = tw.botnames.all() }
end

names.calls = R

-- One call: its name (without "names."), its argument text. Returns the result text.
function names.call(name, argText)
	local f = R[name]
	if not f then error("unknown call names." .. tostring(name), 0) end
	local a = (argText and argText ~= "") and json.decode(argText) or {}
	if type(a) ~= "table" then error("names." .. name .. ": the argument is not an object", 0) end
	return json.encode(f(a))
end

tw.web.names = names
