-- Keep the score sheet's exact JSON bytes in a smaller transfer when an
-- unusually long live match approaches the pitch's 64 KiB snapshot limit.
-- The canonical snapshot and its hash are still those of session:snapshot().
import "session/json"

local json = tw.web.json
local transfer = {}
local PREFIX = "k1:"
local THRESHOLD = 60 * 1024
local WIRE_MAX = 64 * 1024
local SHEET_MAX = 256 * 1024
local CODE_MAX = 4096
local ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
local digits, indices, literals = {}, {}, {}
for i = 0, 63 do
	digits[i] = ALPHABET:sub(i + 1, i + 1)
	indices[ALPHABET:byte(i + 1)] = i
end
for i = 0, 255 do literals[i] = string.char(i) end

-- LZW with a fixed 12-bit dictionary. Each word takes two printable symbols,
-- so the result needs no extra escaping in a JSON snapshot or pitch message.
-- The dictionary stops growing when full. Its size and the expanded sheet
-- length are bounded independently of what the sender puts in the payload.
local function compact(text)
	local added, out, nextCode = {}, {}, 256
	local word = text:byte(1)
	for i = 2, #text do
		local byte = text:byte(i)
		local key = word * 256 + byte
		local code = added[key]
		if code then
			word = code
		else
			out[#out + 1] = digits[word // 64] .. digits[word % 64]
			if nextCode < CODE_MAX then
				added[key] = nextCode
				nextCode = nextCode + 1
			end
			word = byte
		end
	end
	out[#out + 1] = digits[word // 64] .. digits[word % 64]
	return PREFIX .. table.concat(out)
end

local function uncompact(text)
	assert(text:sub(1, #PREFIX) == PREFIX and #text > #PREFIX
		and #text <= WIRE_MAX and (#text - #PREFIX) % 2 == 0, "invalid compact score sheet")
	local added, out, nextCode, size = {}, {}, 256, 0
	local prev
	for i = #PREFIX + 1, #text, 2 do
		local hi, lo = text:byte(i, i + 1)
		assert(indices[hi] and indices[lo], "invalid compact score sheet")
		local code = indices[hi] * 64 + indices[lo]
		local word = literals[code] or added[code]
		if not word and prev and code == nextCode then word = prev .. prev:sub(1, 1) end
		assert(word, "invalid compact score sheet")
		size = size + #word
		assert(size <= SHEET_MAX, "expanded score sheet is too large")
		out[#out + 1] = word
		if prev and nextCode < CODE_MAX then
			added[nextCode] = prev .. word:sub(1, 1)
			nextCode = nextCode + 1
		end
		prev = word
	end
	return table.concat(out)
end

local function gameOf(d)
	local save = type(d) == "table" and d.save
	return type(save) == "table" and type(save.game) == "table" and save.game or nil
end

local function copy(t)
	local out = {}
	for k, v in pairs(t) do out[k] = v end
	return setmetatable(out, getmetatable(t))
end

-- Decode for restore and name checks, including callers holding a parsed
-- object. Copy only the replaced path so a read never changes its argument.
function transfer.read(value, keep)
	local d = type(value) == "string" and json.decode(value, keep) or value
	local game = gameOf(d)
	if not game or type(game.sheet) ~= "string" then return d, false end
	if type(value) == "string" then assert(#value <= WIRE_MAX, "compact snapshot is too large") end
	local sheet = json.decode(uncompact(game.sheet), keep)
	assert(type(sheet) == "table" and not json.isNull(sheet), "invalid compact score sheet")
	local expanded = copy(d)
	expanded.save = copy(d.save)
	expanded.save.game = copy(game)
	expanded.save.game.sheet = sheet
	return expanded, true
end

-- A canonical sheet is an object. Find its closing brace without turning
-- its positions or names into Lua values. Braces inside strings are data.
local function sheetEnd(text, first)
	local depth, i = 0, first
	while true do
		i = text:find('[{}"]', i)
		if not i then return nil end
		local c = text:sub(i, i)
		if c == '"' then
			repeat
				i = text:find('["\\]', i + 1)
				if not i then return nil end
				if text:sub(i, i) == '"' then break end
				i = i + 1
			until false
		elseif c == "{" then
			depth = depth + 1
		else
			depth = depth - 1
			if depth == 0 then return i end
		end
		i = i + 1
	end
end

local function replace(text, first, last, value)
	return text:sub(1, first - 1) .. value .. text:sub(last + 1)
end

function transfer.expand(text)
	assert(type(text) == "string", "snapshotExpand needs snapshot text")
	local d, changed = transfer.read(text, true)
	return changed and json.encode(d) or text
end

function transfer.pack(text)
	assert(type(text) == "string", "snapshotTransfer needs snapshot text")
	if #text < THRESHOLD or #text > SHEET_MAX then return text end
	local _, first = text:find('"sheet":{', 1, true)
	if not first then return text end
	local last = sheetEnd(text, first)
	if not last then return text end
	local packed = compact(text:sub(first, last))
	local wire = replace(text, first, last, '"' .. packed .. '"')
	if #wire >= #text or #wire > WIRE_MAX then return text end
	-- The sheet may only replace save.game.sheet. Preserve a document with
	-- a different layout or a similarly named field exactly as supplied.
	local ok, d = pcall(json.decode, wire)
	local game = ok and gameOf(d)
	if game and game.sheet == packed then return wire end
	return text
end

tw.web.snapshotTransfer = transfer
