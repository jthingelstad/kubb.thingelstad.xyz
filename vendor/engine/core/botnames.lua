-- Bot names (3.0.3, docs/NAMES.md section 15): a computer player is named by its level,
-- "Beginner Bot", "Club Bot" or "Pro Bot", and numbered when a side has several at one
-- level ("Club Bot 2"). Jamie, 2026-12-10: bots are "<Level> Bot", with no rolled player
-- names for them; generated names are for anonymous players, typed names for account
-- holders.
--
-- A bot name is the engine's own text, like "Computer", and is taken only where the name
-- belongs to a computer (a pitch's computer seat, a match's computer player or a side the
-- computer plays whole): session/namecheck. A person's name may never be one, and a typed
-- name with "bot" in it is refused already (core/typednames, `bot`).
--
-- Pure like the core: no os, io or random; it reads what it is given.
import "core/tw"

local botnames = {}

-- The computer's levels, in the Computer row's order, and the word each is named by.
botnames.LEVELS = { "beginner", "club", "pro" }
botnames.WORDS = { beginner = "Beginner", club = "Club", pro = "Pro" }
botnames.WORD = "Bot"
-- The highest number: a side's most players (pitch/lobby TEAM_MAX, which tests hold equal).
-- The first bot of a level on a side has no number; the second is 2.
botnames.MAX = 6

local LEVEL_OF = {}
for level, word in pairs(botnames.WORDS) do LEVEL_OF[word] = level end

-- The name of the n-th bot of `level` on a side (n absent or 1: no number), or nil for a
-- level that is not the computer's or an n out of 1..MAX.
function botnames.name(level, n)
	local word = type(level) == "string" and botnames.WORDS[level] or nil
	if not word then return nil end
	if n == nil then n = 1 end
	if type(n) ~= "number" or n ~= math.floor(n) then return nil end
	if n < 1 or n > botnames.MAX then return nil end
	if n == 1 then return word .. " " .. botnames.WORD end
	return word .. " " .. botnames.WORD .. " " .. math.tointeger(n)
end

-- The level and number of a bot name, or nil when `text` is not one. Exact: one space, the
-- words' own capitals, no "1" ("Club Bot" is the first).
function botnames.parse(text)
	if type(text) ~= "string" then return nil end
	local word, rest = text:match("^(%u%l+) Bot(.*)$")
	local level = word and LEVEL_OF[word]
	if not level then return nil end
	if rest == "" then return level, 1 end
	local d = rest:match("^ ([2-9])$")
	local n = d and tonumber(d)
	if not n or n > botnames.MAX then return nil end
	return level, n
end

function botnames.valid(text)
	return botnames.parse(text) ~= nil
end

-- Every bot name, level by level, then by number.
function botnames.all()
	local out = {}
	for _, level in ipairs(botnames.LEVELS) do
		for n = 1, botnames.MAX do out[#out + 1] = botnames.name(level, n) end
	end
	return out
end

tw.botnames = botnames
