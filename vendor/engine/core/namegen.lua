-- Generated names for players and teams (docs/NAMES.md). Pure: no playdate.*, no
-- math.random. A client passes its own random draw, so the core never picks a seed.
--
-- A name is text made from core/namewords' lists in one of a few shapes:
--   player  "<adjective> <wood>"                  "Mighty Maple"
--   team    "<adjective> <noun>"                  "Wobbly Towers"
--           "The <noun>"                          "The Lumberjacks"
--           "<wood> <noun>"                       "Birch Batons"
-- no longer than namegen.max[kind], not in namewords.never, and with no word that
-- begins with the one before it ("Pine Pinecones"). Nothing else is a name: `valid` is the
-- check every place that shows a name to someone else makes (the pitch, the reel,
-- the share card), so a client that sends free text is shown a default instead.
--
-- Names are stored and sent as their text, never as indices, so adding words never
-- changes a name already held.
--
-- Two sets of words (2.1, docs/NAMES.md section 12): the classic lists, which `roll` draws
-- (a seeded match's computer players and the Tournament's neighbours, so they are frozen),
-- and the themes' words, which every check takes and the name builder's `spin` and a
-- `step` with `whole` offer.
import "core/tw"
import "core/namewords"

local words = tw.namewords

local namegen = {}

namegen.KINDS = { "player", "team" }

-- The longest name, in characters (ASCII: every word is letters only). 16 is the
-- pitch's and the reel's limit (docs/PITCH.md cleanName, the share card).
namegen.max = { player = 16, team = 16 }

namegen.tune = {
	alliterate = 0.6, -- a rolled player name tries for one letter first this often
	tries = 40,       -- draws before roll gives up on a name that fits (never in practice)
	-- How often roll draws each shape, in percent. "The <noun>" has few names, so it
	-- comes up less, or a lobby would see the same one twice.
	shapes = { player = { adj = 100 }, team = { adj = 65, wood = 25, the = 10 } },
}

-- Each kind's shapes, in a fixed order. A shape is its slots, each a list name in
-- core/namewords, with literal words between them.
local SHAPES = {
	player = {
		{ id = "adj", slots = { "adjectives", "woods" } },
	},
	team = {
		{ id = "adj", slots = { "adjectives", "teams" } },
		{ id = "the", prefix = "The", slots = { "teams" } },
		{ id = "wood", slots = { "woods", "teams" } },
	},
}

local function shapeOf(kind, id)
	for _, s in ipairs(SHAPES[kind] or {}) do
		if s.id == id then return s end
	end
end

-- A list's words, whole: the classic words (namewords' own lists, which roll draws) and then
-- each theme's words that are in no classic list, in the themes' order, built once. The
-- never names are a list of their own and have no themes.
local full = {}
local function wordsOf(list)
	if not full[list] then
		local out, seen = {}, {}
		for _, w in ipairs(words[list]) do
			if not seen[w] then out[#out + 1], seen[w] = w, true end
		end
		for _, t in ipairs(words.themes or {}) do
			for _, w in ipairs(t[list] or {}) do
				if not seen[w] then out[#out + 1], seen[w] = w, true end
			end
		end
		full[list] = out
	end
	return full[list]
end

-- Word -> true, per list (every word, classic and themed), built once.
local sets = {}
local function setOf(list)
	if not sets[list] then
		local s = {}
		for _, w in ipairs(wordsOf(list)) do s[w] = true end
		sets[list] = s
	end
	return sets[list]
end

-- The classic words alone, per list, built once.
local classicSets = {}
local function classicOf(list)
	if not classicSets[list] then
		local s = {}
		for _, w in ipairs(words[list]) do s[w] = true end
		classicSets[list] = s
	end
	return classicSets[list]
end

-- The lists' words, whole (classic then themed): what a check takes and the name builder
-- offers. Read only.
function namegen.words(list)
	assert(words[list], "namegen.words: list")
	return wordsOf(list)
end

-- Is `w` a classic word of `list` (one a seeded roll draws, and every release since names
-- began has: docs/NAMES.md "Themes")?
function namegen.isClassic(list, w)
	return classicOf(list)[w] == true
end

-- The themes: { { id, name, adjectives?, woods?, teams? }, ... } (core/namewords). Read only.
function namegen.themes()
	return words.themes or {}
end

local function themeById(id)
	for _, t in ipairs(words.themes or {}) do
		if t.id == id then return t end
	end
end
namegen.theme = themeById

-- The ids of the themes a word of `list` is in, in the themes' order (empty when none).
function namegen.themesOf(list, w)
	local out = {}
	for _, t in ipairs(words.themes or {}) do
		for _, x in ipairs(t[list] or {}) do
			if x == w then out[#out + 1] = t.id break end
		end
	end
	return out
end

-- Words a host gave at run time (namegen.extend, docs/NAMES.md "Words from the host"):
-- words a newer release of the engine added, so a name made from them on a newer client
-- passes this one's check. They are only ever added to the bundled lists: make and parse
-- (so valid, and every boundary) take them; roll, step, all and the session's choices draw
-- from the bundled lists alone, so every client generates the same names. nil when none.
local extra = nil -- { [list] = { word = true }, never = { name = true } }

local function inList(list, w)
	return setOf(list)[w] or (extra ~= nil and extra[list][w]) or false
end

local function isNever(s)
	return setOf("never")[s] or (extra ~= nil and extra.never[s]) or false
end

-- The lists a word may be added to, and the most a host may add to each.
namegen.EXTEND_LISTS = { "adjectives", "woods", "teams" }
namegen.EXTEND_MAX = { words = 1000, never = 1000 }

-- The shortest word of a list, built once.
local shortestOf = {}
local function shortest(list)
	if not shortestOf[list] then
		local n = math.huge
		for _, w in ipairs(words[list]) do n = math.min(n, #w) end
		shortestOf[list] = n
	end
	return shortestOf[list]
end

-- The shapes of a kind: { { id, prefix?, slots = { listName, ... } }, ... }. Read only.
function namegen.shapes(kind)
	return SHAPES[kind]
end

-- The text for parts { shape = id, a word per slot in order }, or nil and why
-- ("kind", "shape", "word", "long", "never", "repeat").
function namegen.make(kind, parts)
	local shape = shapeOf(kind, parts and parts.shape)
	if not SHAPES[kind] then return nil, "kind" end
	if not shape then return nil, "shape" end
	local out = {}
	if shape.prefix then out[1] = shape.prefix end
	for i, list in ipairs(shape.slots) do
		local w = parts[i]
		if type(w) ~= "string" or not inList(list, w) then return nil, "word" end
		out[#out + 1] = w
	end
	local s = table.concat(out, " ")
	if #s > namegen.max[kind] then return nil, "long" end
	if isNever(s) then return nil, "never" end
	for i = 2, #out do
		if out[i]:lower():sub(1, #out[i - 1]) == out[i - 1]:lower() then return nil, "repeat" end
	end
	return s
end

-- The parts of a name, or nil when the text is not a name of this kind. Exact: one
-- space between words, the words' own capitals.
function namegen.parse(kind, s)
	if type(s) ~= "string" or not SHAPES[kind] or #s > namegen.max[kind] then return nil end
	local ws = {}
	for w in s:gmatch("[^ ]+") do ws[#ws + 1] = w end
	if table.concat(ws, " ") ~= s then return nil end
	for _, shape in ipairs(SHAPES[kind]) do
		local first = 1
		if shape.prefix then
			if ws[1] == shape.prefix then first = 2 else first = nil end
		end
		if first and #ws == first - 1 + #shape.slots then
			local parts, ok = { shape = shape.id }, true
			for i, list in ipairs(shape.slots) do
				local w = ws[first - 1 + i]
				if not inList(list, w) then ok = false break end
				parts[i] = w
			end
			if ok and namegen.make(kind, parts) == s then return parts end
		end
	end
	return nil
end

function namegen.valid(kind, s)
	return namegen.parse(kind, s) ~= nil
end

-- A name rolled with the client's draw: rand(n) returns an integer 1..n. `keep`
-- holds parts to keep (a locked slot): { shape = id, [i] = word }; slots without a
-- word are drawn from the words that still fit. Returns the name and its parts, or
-- nil when the kept words leave no room.
function namegen.roll(kind, rand, keep)
	local shapes = SHAPES[kind]
	assert(shapes, "namegen.roll: kind")
	assert(type(rand) == "function", "namegen.roll: rand")
	keep = keep or {}
	for _ = 1, namegen.tune.tries do
		local shape = shapeOf(kind, keep.shape)
		if not shape then
			local r, weights = rand(100), namegen.tune.shapes[kind]
			for _, s in ipairs(shapes) do
				r = r - (weights[s.id] or 0)
				if r <= 0 then shape = s break end
			end
			shape = shape or shapes[1]
		end
		local parts = { shape = shape.id }
		-- A kept word is kept only from the bundled lists: a word a host served
		-- (namegen.extend) or not a word at all is drawn again like an open slot.
		if keep.shape == shape.id then
			for i, list in ipairs(shape.slots) do
				if setOf(list)[keep[i]] then parts[i] = keep[i] end
			end
		end
		-- Characters left for slot i: the length less the prefix, the spaces, the
		-- words already chosen and the shortest word of each slot still open.
		local function room(i)
			local left = namegen.max[kind] - (#shape.slots - 1)
			if shape.prefix then left = left - #shape.prefix - 1 end
			for j, list in ipairs(shape.slots) do
				if j ~= i then left = left - (parts[j] and #parts[j] or shortest(list)) end
			end
			return left
		end
		-- A player's wood first, so the adjective can share its letter.
		for i = #shape.slots, 1, -1 do
			local w = parts[i]
			if not w then
				local pool, left = {}, room(i)
				for _, x in ipairs(words[shape.slots[i]]) do
					if #x <= left then pool[#pool + 1] = x end
				end
				local list = pool
				if kind == "player" and i == 1 and parts[2]
					and rand(1000) <= namegen.tune.alliterate * 1000 then
					local letter = parts[2]:sub(1, 1)
					local same = {}
					for _, x in ipairs(list) do
						if x:sub(1, 1) == letter then same[#same + 1] = x end
					end
					if #same > 0 then pool = same end
				end
				if #pool == 0 then return nil end -- the kept words leave no room
				w = pool[rand(#pool)]
			end
			parts[i] = w
		end
		local s = namegen.make(kind, parts)
		if s then return s, parts end
	end
	return nil
end

-- A turn of the name builder's reels (2.1; docs/NAMES.md "Reels"): a name from the whole
-- lists (classic and themed words) with the client's draw, rand(n) 1..n. `parts` is the name
-- the reels show now ({ shape = id, [i] = word }, or nil for none) and `lock` the slots to
-- hold ({ i, ... }, 1-based). The shape of `parts` is kept and every slot not held is drawn
-- again, a word other than the one it showed where another fits, so spinning all is
-- `lock` empty and spinning one part is every other slot held. opts:
--   theme     a theme's id: an open slot draws from that theme's words of its list, where
--             the theme has one that fits (else from the whole list)
--   surprise  a whole new name: any shape, nothing held
-- A held word that is not a word of its list is drawn again. Returns the name and its
-- parts, or nil when the held words leave no name. Draws nothing a seeded match draws
-- (namegen.roll is that, and is unchanged).
function namegen.spin(kind, rand, parts, lock, opts)
	local shapes = SHAPES[kind]
	assert(shapes, "namegen.spin: kind")
	assert(type(rand) == "function", "namegen.spin: rand")
	opts = opts or {}
	local was = (not opts.surprise) and parts and shapeOf(kind, parts.shape) or nil
	local held = {}
	if was then
		for _, i in ipairs(lock or {}) do
			if was.slots[i] and setOf(was.slots[i])[parts[i]] then held[i] = true end
		end
	end
	local theme = opts.theme and themeById(opts.theme) or nil
	for pass = 1, 2 do -- 1: an open slot changes its word where it can; 2: any word
		for _ = 1, namegen.tune.tries do
			local shape = was
			if not shape then
				local r, weights = rand(100), namegen.tune.shapes[kind]
				for _, s in ipairs(shapes) do
					r = r - (weights[s.id] or 0)
					if r <= 0 then shape = s break end
				end
				shape = shape or shapes[1]
			end
			local out = { shape = shape.id }
			for i in pairs(held) do out[i] = parts[i] end
			local function room(i)
				local left = namegen.max[kind] - (#shape.slots - 1)
				if shape.prefix then left = left - #shape.prefix - 1 end
				for j, list in ipairs(shape.slots) do
					if j ~= i then
						local n = math.huge
						for _, x in ipairs(wordsOf(list)) do n = math.min(n, #x) end
						left = left - (out[j] and #out[j] or n)
					end
				end
				return left
			end
			local ok = true
			for i = #shape.slots, 1, -1 do
				if not out[i] then
					local list, left = shape.slots[i], room(i)
					local old = was and parts[i] or nil
					local function pool(src)
						local p = {}
						for _, x in ipairs(src) do
							if #x <= left and (pass == 2 or x ~= old) then p[#p + 1] = x end
						end
						return p
					end
					local p = theme and theme[list] and pool(theme[list]) or {}
					if #p == 0 then p = pool(wordsOf(list)) end
					if kind == "player" and i == 1 and out[2]
						and rand(1000) <= namegen.tune.alliterate * 1000 then
						local letter, same = out[2]:sub(1, 1), {}
						for _, x in ipairs(p) do
							if x:sub(1, 1) == letter then same[#same + 1] = x end
						end
						if #same > 0 then p = same end
					end
					if #p == 0 then ok = false break end
					out[i] = p[rand(#p)]
				end
			end
			local s = ok and namegen.make(kind, out)
			if s then return s, out end
		end
	end
	return nil
end

-- The next word in slot `i` of `parts` (dir 1 or -1), skipping words that would
-- make the name too long: what a slot picker shows as the player scrolls. Returns
-- the new name and parts, or nil when no other word fits.
--
-- `whole` (2.1) steps through the whole list, the themes' words too, as the name builder
-- does; without it, the classic words alone, as before.
function namegen.step(kind, parts, i, dir, whole)
	local shape = shapeOf(kind, parts and parts.shape)
	assert(shape and shape.slots[i], "namegen.step: slot")
	local list = whole and wordsOf(shape.slots[i]) or words[shape.slots[i]]
	local at = 0
	for j, w in ipairs(list) do
		if w == parts[i] then at = j break end
	end
	local n = #list
	for k = 1, n - 1 do
		local j = (at - 1 + k * (dir < 0 and -1 or 1)) % n + 1
		local next = { shape = parts.shape }
		for x = 1, #shape.slots do next[x] = parts[x] end
		next[i] = list[j]
		local s = namegen.make(kind, next)
		if s then return s, next end
	end
	return nil
end

-- A table with exactly the keys 1..n.
local function isList(t)
	if type(t) ~= "table" then return false end
	local n = 0
	for _ in pairs(t) do n = n + 1 end
	return n == #t
end

-- Take a host's extra words (docs/NAMES.md "Words from the host"), replacing any it gave
-- before: add = { adjectives = { word, ... }, woods = {...}, teams = {...} } (a list left
-- out adds nothing), never = { name, ... }. Each word is one capitalised word of letters
-- (the lists' own rule), no longer than the longest name, in no bundled list and in one
-- list only; a never name is text of letters and single spaces, at most the longest name,
-- and is kept only when it holds an added word, so the host can never take away a name
-- the bundled lists make. Everything is checked before anything changes: true and the
-- counts { adjectives = n, woods = n, teams = n, never = n }, or nil and why, with the
-- words as they were. namegen.extend(nil) goes back to the bundled lists alone.
function namegen.extend(add, never)
	if add == nil and never == nil then
		extra = nil
		return true, { adjectives = 0, woods = 0, teams = 0, never = 0 }
	end
	if type(add) ~= "table" then return nil, "the words are a table of lists" end
	local longest = math.max(namegen.max.player, namegen.max.team)
	local known = {}
	for _, list in ipairs(namegen.EXTEND_LISTS) do known[list] = true end
	for k in pairs(add) do
		if not known[k] then return nil, "no list " .. tostring(k) end
	end
	local out, counts, owner, total = {}, {}, {}, 0
	for _, list in ipairs(namegen.EXTEND_LISTS) do
		local ws = add[list]
		if ws ~= nil and not isList(ws) then return nil, list .. " is a list" end
		if ws ~= nil and #ws > namegen.EXTEND_MAX.words then return nil, "more than " .. namegen.EXTEND_MAX.words .. " words" end
		out[list], counts[list] = {}, 0
		for i, w in ipairs(ws or {}) do
			if type(w) ~= "string" or not w:match("^%u%l+$") or #w > longest then
				return nil, list .. "[" .. i .. "] is not one capitalised word of letters"
			end
			for _, other in ipairs(namegen.EXTEND_LISTS) do
				if setOf(other)[w] then return nil, list .. "[" .. i .. "] is already a word" end
			end
			if owner[w] then return nil, list .. "[" .. i .. "] is added twice" end
			owner[w] = list
			out[list][w] = true
			counts[list] = counts[list] + 1
			total = total + 1
		end
	end
	if total > namegen.EXTEND_MAX.words then return nil, "more than " .. namegen.EXTEND_MAX.words .. " words" end
	if never ~= nil and not isList(never) then return nil, "never is a list" end
	if never ~= nil and #never > namegen.EXTEND_MAX.never then return nil, "more than " .. namegen.EXTEND_MAX.never .. " never names" end
	out.never, counts.never = {}, 0
	for i, s in ipairs(never or {}) do
		if type(s) ~= "string" or #s > longest or not s:match("^%u[%a ]*%a$") or not s:find(" ", 1, true)
			or s:find("  ", 1, true) then
			return nil, "never[" .. i .. "] is not a name"
		end
		local holds = false
		for w in s:gmatch("%a+") do
			if owner[w] then holds = true end
		end
		if holds and not out.never[s] then
			out.never[s] = true
			counts.never = counts.never + 1
		end
	end
	extra = out
	return true, counts
end

-- Every name of a kind, sorted, from the whole lists (classic and themed words): for tools
-- and tests (docs/NAMES.md "Review"), not for a device at play.
function namegen.all(kind)
	local out = {}
	for _, shape in ipairs(SHAPES[kind]) do
		local function walk(i, parts)
			if i > #shape.slots then
				local s = namegen.make(kind, parts)
				if s then out[#out + 1] = s end
				return
			end
			for _, w in ipairs(wordsOf(shape.slots[i])) do
				parts[i] = w
				walk(i + 1, parts)
			end
			parts[i] = nil
		end
		walk(1, { shape = shape.id })
	end
	table.sort(out)
	return out
end

tw.namegen = namegen
