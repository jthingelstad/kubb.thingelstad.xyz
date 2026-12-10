-- Typed names (3.0, docs/NAMES.md section 13): the shape a name a person typed must have.
-- In 3.0 a signed-in player types their own name and the name of each pitch they make
-- (Jamie, 2026-12-10). Only the api judges the words (fixed rules and Claude Haiku); it
-- vouches for a player's name in the signed card and for a pitch's in the pitch record,
-- and the pitch server writes only those into a document. The engine cannot ask the api,
-- so what it checks is the shape: the characters, the length, the spacing, nothing that
-- reads as a link, an email or a handle, and nothing that poses as a bot, as the engine's
-- own names or as the game. The api, the pitch server and every client hold a name to the
-- same rules: this file, or a port of `typednames.rules()` (names.typedRules).
--
-- Pure like the core: no os, io or random; it reads what it is given.
import "core/tw"
import "core/pitchnames"
import "core/namewords"

local typednames = {}

-- Bump with any change to the rules below, so a port written from names.typedRules can tell
-- it is out of date.
typednames.RULES = 1
typednames.KINDS = { "player", "pitch" }

-- Length in characters (code points; every allowed character is one UTF-16 unit too).
typednames.MIN = 3
typednames.MAX = 24
-- At most this many digits in a name (a shirt number or a year, not a phone number).
typednames.MAX_DIGITS = 4

-- The letters: ASCII, Latin-1's letters, Latin Extended-A and -B and Latin Extended
-- Additional (accents, Vietnamese), less the multiplication and division signs and the
-- click letters (U+01C0..U+01C3, which look like | || ‡ !). No other script: a look-alike
-- from another alphabet ("Аdmin" with a Cyrillic А) cannot get in.
typednames.LETTERS = {
	{ 0x41, 0x5A }, { 0x61, 0x7A }, { 0xC0, 0xD6 }, { 0xD8, 0xF6 }, { 0xF8, 0x1BF }, { 0x1C4, 0x24F },
	{ 0x1E00, 0x1EFF },
}
typednames.DIGITS = { { 0x30, 0x39 } }
-- The punctuation a name may hold, between letters or digits: an apostrophe (O'Brien), a
-- hyphen (Mary-Kate), a full stop (Jr., J.R.) and an ampersand (Sam & Max).
typednames.PUNCTUATION = "'-.&"

-- What clean() folds before a check: the typographic apostrophes and hyphens a phone's
-- keyboard types, to the plain ones above.
typednames.FOLD = {
	[0x2018] = 0x27, [0x2019] = 0x27, [0x02BC] = 0x27, [0x2032] = 0x27,
	[0x2010] = 0x2D, [0x2011] = 0x2D, [0x2012] = 0x2D, [0x2013] = 0x2D,
}

-- White space clean() makes one space (JavaScript's \s, as pitch/lobby's cleanName).
local SPACE = { [0x09] = true, [0x0a] = true, [0x0b] = true, [0x0c] = true, [0x0d] = true, [0x20] = true,
	[0xa0] = true, [0x1680] = true, [0x2028] = true, [0x2029] = true, [0x202f] = true, [0x205f] = true,
	[0x3000] = true, [0xfeff] = true }
for cp = 0x2000, 0x200a do SPACE[cp] = true end

-- Words (compared lower case, split at spaces and punctuation) that pose as a bot or as
-- the people who run the game; and runs of letters (lower case, everything else left out,
-- so "Throwing-Wood" and "throwing wood" are both "throwingwood") that pose as the game.
typednames.BOT_WORDS = { "bot", "bots", "robot", "robots", "computer", "computers", "cpu" }
typednames.STAFF_WORDS = { "admin", "administrator", "moderator", "official", "staff" }
typednames.GAME_RUNS = { "throwingwood", "pitchside", "planetkubb", "kubbengine" }
-- Text that is the start of a link however it is spaced.
typednames.LINK_RUNS = { "http", "www" }

-- Why a name is refused, a code each (the api turns a code into its own words):
typednames.WHY = {
	"text",        -- not a string, or not UTF-8
	"clean",       -- not in its clean form (clean(text) differs: spaces, curly apostrophes)
	"short",       -- fewer than MIN characters
	"long",        -- more than MAX characters
	"handle",      -- an @: an email or a handle
	"link",        -- a link: http, www, or a full stop between a word and two letters (x.co)
	"character",   -- a character outside LETTERS, DIGITS, PUNCTUATION and space
	"letter",      -- no letter at all
	"digits",      -- more than MAX_DIGITS digits
	"punctuation", -- punctuation first, two together, or last (but a full stop)
	"default",     -- one of the engine's own names: Computer, Team A, Team B, Player n
	"bot",         -- poses as a bot (BOT_WORDS)
	"staff",       -- poses as the people who run the game (STAFF_WORDS)
	"game",        -- poses as the game (GAME_RUNS)
	"house",       -- a pitch named as a house pitch (pitchnames.house), kind "pitch"
	"never",       -- a name the engine never makes, for safety (namewords.never, pitchnames.never)
}

local function inRanges(ranges, cp)
	for _, r in ipairs(ranges) do
		if cp >= r[1] and cp <= r[2] then return true end
	end
	return false
end
local function isLetter(cp) return inRanges(typednames.LETTERS, cp) end
local function isDigit(cp) return cp >= 0x30 and cp <= 0x39 end
local PUNCT = {}
for i = 1, #typednames.PUNCTUATION do PUNCT[typednames.PUNCTUATION:byte(i)] = true end

local function utf8ok(s)
	return type(s) == "string" and utf8.len(s) ~= nil
end

-- A name as it is checked and kept: white space runs made one space and trimmed, the
-- typographic apostrophes and hyphens folded. nil for what is not UTF-8 text. Nothing else
-- changes: a character the rules refuse stays, to be refused.
function typednames.clean(s)
	if not utf8ok(s) then return nil end
	local out, inSpace = {}, false
	for _, cp in utf8.codes(s) do
		if SPACE[cp] then
			if not inSpace then out[#out + 1] = 0x20 end
			inSpace = true
		else
			out[#out + 1] = typednames.FOLD[cp] or cp
			inSpace = false
		end
	end
	local i, j = 1, #out
	while i <= j and out[i] == 0x20 do i = i + 1 end
	while j >= i and out[j] == 0x20 do j = j - 1 end
	local t = {}
	for k = i, j do t[#t + 1] = utf8.char(out[k]) end
	return table.concat(t)
end

local function setOf(list)
	local s = {}
	for _, w in ipairs(list) do s[w] = true end
	return s
end
local BOT, STAFF = setOf(typednames.BOT_WORDS), setOf(typednames.STAFF_WORDS)

-- The whole names the generators never make (docs/NAMES.md section 5), lower case: a pair of
-- fine words that reads as something else ("Chalk Lane"). Built once.
local never
local function NEVER()
	if never then return never end
	never = {}
	for _, list in ipairs { tw.namewords.never, tw.pitchnames.never } do
		for _, s in ipairs(list) do never[s:lower()] = true end
	end
	return never
end
typednames.never = function()
	local out = {}
	for s in pairs(NEVER()) do out[#out + 1] = s end
	table.sort(out)
	return out
end

-- Is `s` a name a person may type, as kind ("player" or "pitch")? -> true, or false and a
-- code from WHY. The order is fixed, so every port gives the same code.
function typednames.check(kind, s)
	if not utf8ok(s) then return false, "text" end
	if typednames.clean(s) ~= s then return false, "clean" end
	local n = utf8.len(s)
	if n < typednames.MIN then return false, "short" end
	if n > typednames.MAX then return false, "long" end
	local lower = s:lower() -- ASCII only: the words below are ASCII
	if lower:find("@", 1, true) then return false, "handle" end
	local runs = lower:gsub("[^a-z]", "")
	for _, r in ipairs(typednames.LINK_RUNS) do
		if runs:find(r, 1, true) then return false, "link" end
	end
	-- a full stop between a letter or digit and two letters (x.co, café.fr), by code point:
	-- LETTERS' letters, accented ones too
	local cps = {}
	for _, cp in utf8.codes(s) do cps[#cps + 1] = cp end
	for i = 2, #cps - 2 do
		if cps[i] == 0x2E and (isLetter(cps[i - 1]) or isDigit(cps[i - 1]))
			and isLetter(cps[i + 1]) and isLetter(cps[i + 2]) then
			return false, "link"
		end
	end
	local letters, digits, prev, last = 0, 0, nil, nil
	for _, cp in utf8.codes(s) do
		local p = cp < 0x80 and PUNCT[cp]
		if isLetter(cp) then
			letters = letters + 1
		elseif isDigit(cp) then
			digits = digits + 1
		elseif not p and cp ~= 0x20 then
			return false, "character"
		end
		prev, last = last, cp
		if p and (prev == nil or (prev < 0x80 and PUNCT[prev])) then return false, "punctuation" end
	end
	if letters == 0 then return false, "letter" end
	if digits > typednames.MAX_DIGITS then return false, "digits" end
	if last < 0x80 and PUNCT[last] and last ~= 0x2E then return false, "punctuation" end
	if lower == "computer" or lower == "team a" or lower == "team b" or lower:match("^player %d+$") then
		return false, "default"
	end
	local bot, staff = false, false
	for w in lower:gmatch("[a-z]+") do
		bot = bot or BOT[w] == true
		staff = staff or STAFF[w] == true
	end
	if bot then return false, "bot" end
	if staff then return false, "staff" end
	for _, r in ipairs(typednames.GAME_RUNS) do
		if runs:find(r, 1, true) then return false, "game" end
	end
	if kind == "pitch" then
		for _, h in pairs(tw.pitchnames.house) do
			if type(h) == "string" and h:lower() == lower then return false, "house" end
		end
	end
	if NEVER()[lower] then return false, "never" end
	return true
end

function typednames.valid(kind, s)
	return (typednames.check(kind, s))
end

-- The rules as data, for a port outside Lua (the api, the pitch server): names.typedRules.
function typednames.rules()
	local function copy(t)
		if type(t) ~= "table" then return t end
		local o = {}
		for k, v in pairs(t) do o[k] = copy(v) end
		return o
	end
	local fold = {}
	for from, to in pairs(typednames.FOLD) do fold[#fold + 1] = { from, to } end
	table.sort(fold, function(a, b) return a[1] < b[1] end)
	return {
		rules = typednames.RULES, kinds = copy(typednames.KINDS),
		min = typednames.MIN, max = typednames.MAX, maxDigits = typednames.MAX_DIGITS,
		letters = copy(typednames.LETTERS), digits = copy(typednames.DIGITS),
		punctuation = typednames.PUNCTUATION, fold = fold,
		botWords = copy(typednames.BOT_WORDS), staffWords = copy(typednames.STAFF_WORDS),
		gameRuns = copy(typednames.GAME_RUNS), linkRuns = copy(typednames.LINK_RUNS),
		why = copy(typednames.WHY), house = copy(tw.pitchnames.house), never = typednames.never(),
	}
end

tw.typednames = typednames
