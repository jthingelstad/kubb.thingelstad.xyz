-- Badges (engine 2.1.0, Win streak 2.1.2; docs/BADGES.md): what a player earns across their matches, worked
-- out the same way by every client and the api from per-match facts (session/badgefacts).
-- Pure: no os.*, io.* or math.random; dates are passed in as "YYYY-MM-DD" text.
--
--   badges.DEFS                 the badges, in the order a screen lists them
--   badges.season(date)         "yyyy-mm": the season a day falls in (the first-Monday rule)
--   badges.seasonDays(season)   its first and last day, "YYYY-MM-DD"
--   badges.count(matches, o)    each badge's count and level from one player's stored facts
--   badges.diff(before, after)  the levels gained between two counts
--   badges.adornment(levels)    the king's adornment step, 0 to 3, from the levels earned
--
-- Reached through kubbCall("badges.<name>") (session/api.lua; docs/SESSION.md "Badges"). No
-- session is needed, and none is touched. Nothing here is read by a match: no hash moves.
--
-- Jamie, 2026-12-08: badges reward "the kubb a real player is proud of, and the habit of
-- playing together"; they never punish a missed week. Levels are the game's own three,
-- Beginner, Club and Pro; a badge's first earn is Beginner. Bots earn nothing, and a match
-- on one device (against a bot) earns Throws and Matches only. (2.1.0 also refused a Kid
-- match's facts, `kid`; Kid mode went in 2.1.1, and facts stored with `kid: true` still
-- count for nothing.)
import "core/tw"
import "core/scenes"
import "session/json"

local json = tw.web.json
local fmt, floor, mtype = string.format, math.floor, math.type

local badges = {}

badges.LEVELS = { "beginner", "club", "pro" }
badges.LEVEL_NAMES = { beginner = "Beginner", club = "Club", pro = "Pro" }
badges.FAMILIES = { "throws", "matches", "together", "rhythm" }
badges.FAMILY_NAMES = { throws = "Throws", matches = "Matches", together = "Together", rhythm = "Rhythm and range" }
-- the families a match on one device earns (Jamie, 2026-12-08: "Games on a device earn
-- badges"; the plan's "Keeping it fair enough": Throws and Matches only)
badges.DEVICE_FAMILIES = { throws = true, matches = true }
-- The king's adornments (Jamie, 2026-12-08, option c): every level earned counts one;
-- a band on the crown at 10, a cape at 30, a golden crown at 60.
badges.ADORNMENTS = { 10, 30, 60 }
-- A full pitch counts signed-in accounts, not members (the plan's "Keeping it fair
-- enough"): six on six, every seat a person with an account.
badges.FULL_ACCOUNTS = 12
-- Kubb night: a game on the same pitch in this many of any run of this many weeks.
badges.NIGHT_WEEKS, badges.NIGHT_OF = 4, 6

local SCENE_COUNT = #tw.scenes.list
local SURFACE_COUNT = #tw.scenes.SURFACES

-- ---------- the badges ----------
--
-- A badge: { id, family, name, words, levels = { beginner, club, pro }, measure, ... ,
-- season? }. `levels` are the counts each level takes; docs/BADGES.md gives each one's
-- basis (the play reference by level, docs/reference/PLAY.md, or an estimate). `measure`
-- says what is counted over the player's matches:
--   sum      add up the number `field` of each match
--   matches  the matches `test` (badges.TESTS) holds for
--   distinct the different values of `field`
--   most     the most matches sharing one value of `field` (one pitch)
--   mostEach the most matches sharing one entry of the list `field` (one opponent)
--   night    kubb nights (badges.nights)
--   streak   the most matches won in a row (badges.streak)
-- `season` (optional; no 2.1 badge has one): "current", counted only over the matches of
-- the season count's `season` names, or a season "yyyy-mm", counted only over that one.
badges.DEFS = {
	-- Throws: the match's log, throw by throw
	{ id = "double", family = "throws", name = "Double", words = "Two field kubbs with one baton.",
		levels = { 1, 20, 75 }, measure = "sum", field = "doubles" },
	{ id = "triple", family = "throws", name = "Triple", words = "Three or more field kubbs with one baton.",
		levels = { 1, 10, 50 }, measure = "sum", field = "triples" },
	{ id = "firstBase", family = "throws", name = "First baseline kubb", words = "The first baseline kubb of the match.",
		levels = { 1, 10, 40 }, measure = "matches", test = "firstBase" },
	{ id = "eightMetres", family = "throws", name = "Eight metres", words = "A baseline kubb down.",
		levels = { 1, 25, 120 }, measure = "sum", field = "base" },
	{ id = "kingsEnd", family = "throws", name = "King's end", words = "Win the match on the king.",
		levels = { 1, 10, 50 }, measure = "matches", test = "king" },
	{ id = "cleanTurn", family = "throws", name = "Clean turn", words = "Every kubb down with batons to spare.",
		levels = { 1, 10, 50 }, measure = "sum", field = "cleanTurns" },
	{ id = "tightDrill", family = "throws", name = "Tight drill", words = "Throw in kubbs that end up touching.",
		levels = { 1, 5, 20 }, measure = "sum", field = "tightDrills" },
	-- Matches: the result and score
	{ id = "played", family = "matches", name = "Played", words = "Play a match to its end.",
		levels = { 1, 25, 150 }, measure = "matches", test = "played" },
	{ id = "winner", family = "matches", name = "Winner", words = "Win a match.",
		levels = { 1, 10, 50 }, measure = "matches", test = "won" },
	{ id = "comeback", family = "matches", name = "Comeback", words = "Win after trailing by three baseline kubbs.",
		levels = { 1, 5, 20 }, measure = "matches", test = "comeback" },
	{ id = "winStreak", family = "matches", name = "Win streak", words = "Win matches in a row.",
		levels = { 3, 5, 10 }, measure = "streak" },
	{ id = "beatPro", family = "matches", name = "Beat the Pro bot", words = "Win a match against the Pro bot.",
		levels = { 1, 5, 25 }, measure = "matches", test = "beatPro" },
	-- Together: who was seated, and their cards (the api's fields)
	{ id = "fullPitch", family = "together", name = "Full pitch", words = "Play six on six.",
		levels = { 1, 5, 25 }, measure = "matches", test = "full" },
	{ id = "regular", family = "together", name = "Regular", words = "Play 10 games on one pitch.",
		levels = { 10, 30, 100 }, measure = "most", field = "pitch" },
	{ id = "threeCountries", family = "together", name = "Three countries", words = "Play with people from three countries.",
		levels = { 1, 5, 20 }, measure = "matches", test = "countries" },
	{ id = "host", family = "together", name = "Host", words = "Start 10 games.",
		levels = { 10, 50, 200 }, measure = "matches", test = "host" },
	{ id = "rivals", family = "together", name = "Rivals", words = "Play 20 games against one player.",
		levels = { 20, 50, 150 }, measure = "mostEach", field = "opponents" },
	-- Rhythm and range: dates and settings across matches
	{ id = "kubbNight", family = "rhythm", name = "Kubb night", words = "A game on the same pitch in 4 of any 6 weeks.",
		levels = { 1, 10, 40 }, measure = "night" },
	{ id = "allScenes", family = "rhythm", name = "All nine scenes", words = "Play a match in every scene.",
		levels = { 3, 6, SCENE_COUNT }, measure = "distinct", field = "scene" },
	{ id = "everySurface", family = "rhythm", name = "Every surface", words = "Play on every surface.",
		levels = { 2, 4, SURFACE_COUNT }, measure = "distinct", field = "surface" },
	{ id = "yearOfKubb", family = "rhythm", name = "A year of kubb", words = "Play in twelve seasons.",
		levels = { 3, 6, 12 }, measure = "distinct", field = "season" },
}

badges.byId = {}
for _, d in ipairs(badges.DEFS) do badges.byId[d.id] = d end

-- ---------- dates and seasons ----------

local DAYS = { 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31 }
local function leap(y) return (y % 4 == 0 and y % 100 ~= 0) or y % 400 == 0 end
local function monthDays(y, m) return (m == 2 and leap(y)) and 29 or DAYS[m] end

-- "YYYY-MM-DD" -> y, m, d (integers), or nil for anything else.
function badges.parseDate(s)
	if type(s) ~= "string" then return nil end
	local y, m, d = s:match("^(%d%d%d%d)%-(%d%d)%-(%d%d)$")
	if not y then return nil end
	y, m, d = tonumber(y), tonumber(m), tonumber(d)
	if m < 1 or m > 12 or d < 1 or d > monthDays(y, m) then return nil end
	return y, m, d
end

-- Days since 1970-01-01 (Howard Hinnant's days_from_civil, as core/notation's).
local function days(y, m, d)
	y = (m <= 2) and (y - 1) or y
	local era = (y >= 0 and y or y - 399) // 400
	local yoe = y - era * 400
	local doy = (153 * (m + (m > 2 and -3 or 9)) + 2) // 5 + d - 1
	local doe = yoe * 365 + yoe // 4 - yoe // 100 + doy
	return era * 146097 + doe - 719468
end
badges.days = days

-- 0 Monday .. 6 Sunday (1970-01-01 was a Thursday).
local function weekday(n) return (n + 3) % 7 end
-- The week a day is in, counted in Mondays: the same number from a Monday to its Sunday.
local function weekOf(n) return (n + 3) // 7 end

-- The day of the month of a month's first Monday.
local function firstMonday(y, m)
	return 1 + (7 - weekday(days(y, m, 1))) % 7
end

local function seasonName(y, m) return fmt("%04d-%02d", y, m) end

-- The season a day falls in (Jamie, 2026-12-08: "Seasons reset on the first Monday of each
-- month"): a season is named for the month whose first Monday starts it, and runs to the
-- day before the next month's first Monday. Days before a month's first Monday are the
-- previous month's season. nil and why for a date that is not "YYYY-MM-DD".
function badges.season(date)
	local y, m, d = badges.parseDate(date)
	if not y then return nil, "a date is \"YYYY-MM-DD\"" end
	if d >= firstMonday(y, m) then return seasonName(y, m) end
	if m == 1 then return seasonName(y - 1, 12) end
	return seasonName(y, m - 1)
end

-- A season's first and last day: { start, ends } ("YYYY-MM-DD"), or nil and why.
function badges.seasonDays(season)
	local y, m = (type(season) == "string" and season or ""):match("^(%d%d%d%d)%-(%d%d)$")
	y, m = tonumber(y), tonumber(m)
	if not y or m < 1 or m > 12 then return nil, "a season is \"yyyy-mm\"" end
	local ny, nm = y, m + 1
	if nm == 13 then ny, nm = y + 1, 1 end
	local nextStart = days(ny, nm, firstMonday(ny, nm))
	local last = nextStart - 1
	-- the last day back to a date: it is in m (or the first days of nm, before its Monday)
	local ly, lm, ld = ny, nm, firstMonday(ny, nm) - 1
	if ld < 1 then ly, lm = y, m; ld = monthDays(y, m) end
	assert(days(ly, lm, ld) == last)
	return { start = fmt("%04d-%02d-%02d", y, m, firstMonday(y, m)), ends = fmt("%04d-%02d-%02d", ly, lm, ld) }
end

-- ---------- counting ----------

local function isCount(v) return mtype(v) == "integer" and v >= 0 end

-- What each test holds for, from one match's facts (session/badgefacts's seat record,
-- with the api's own fields beside them: pitch, host, countries, accounts, opponents).
badges.TESTS = {
	-- how is shared by both seats. resigned alone only names the losing side.
	played = function(m) return m.how ~= "resigned" and (m.result == "won" or m.result == "lost") end,
	won = function(m) return m.result == "won" end,
	firstBase = function(m) return m.firstBase == true end,
	king = function(m) return m.king == true end,
	comeback = function(m) return m.result == "won" and m.comeback == true end,
	beatPro = function(m) return m.result == "won" and m.vsBot == "pro" end,
	full = function(m) return m.full == true and isCount(m.accounts) and m.accounts >= badges.FULL_ACCOUNTS end,
	countries = function(m)
		if type(m.countries) ~= "table" then return false end
		local seen, n = {}, 0
		for _, c in ipairs(m.countries) do
			if type(c) == "string" and c ~= "" and not seen[c] then seen[c] = true; n = n + 1 end
		end
		return n >= 3
	end,
	host = function(m) return m.host == true end,
}

-- Kubb nights: for each pitch, the weeks it saw a game; a week counts when it and at
-- least NIGHT_WEEKS - 1 others of the NIGHT_OF weeks ending with it saw one. The count is
-- the most such weeks on one pitch. A missed week takes nothing away.
function badges.nights(list)
	local byPitch = {}
	for _, m in ipairs(list) do
		local y, mo, d = badges.parseDate(m.date)
		if y and type(m.pitch) == "string" and m.pitch ~= "" then
			local w = byPitch[m.pitch]
			if not w then w = {}; byPitch[m.pitch] = w end
			w[weekOf(days(y, mo, d))] = true
		end
	end
	local best = 0
	for _, w in pairs(byPitch) do
		local n = 0
		for week in pairs(w) do
			local in6 = 0
			for k = week - badges.NIGHT_OF + 1, week do if w[k] then in6 = in6 + 1 end end
			if in6 >= badges.NIGHT_WEEKS then n = n + 1 end
		end
		if n > best then best = n end
	end
	return best
end

-- The most matches won in a row, in the order the list gives them (the order they were
-- played, oldest first: the api sorts a player's records by when it kept them). A loss
-- ends a run, and a resign is a loss; a record with no result (not played to its end)
-- neither adds to a run nor ends it. Jamie, 2026-12-09: "Remove the games setting, replace
-- it with win streaks" (engine 2.1.2: Win streak takes Best of five's place).
function badges.streak(list)
	local run, best = 0, 0
	for _, m in ipairs(list) do
		if m.result == "won" then
			run = run + 1
			if run > best then best = run end
		elseif m.result == "lost" then
			run = 0
		end
	end
	return best
end

local MEASURES = {
	sum = function(def, list)
		local n = 0
		for _, m in ipairs(list) do if isCount(m[def.field]) then n = n + m[def.field] end end
		return n
	end,
	matches = function(def, list)
		local test, n = badges.TESTS[def.test], 0
		for _, m in ipairs(list) do if test(m) then n = n + 1 end end
		return n
	end,
	distinct = function(def, list)
		local seen, n = {}, 0
		for _, m in ipairs(list) do
			local v = m[def.field]
			if type(v) == "string" and v ~= "" and not seen[v] then seen[v] = true; n = n + 1 end
		end
		return n
	end,
	most = function(def, list)
		local by, best = {}, 0
		for _, m in ipairs(list) do
			local v = m[def.field]
			if type(v) == "string" and v ~= "" then
				by[v] = (by[v] or 0) + 1
				if by[v] > best then best = by[v] end
			end
		end
		return best
	end,
	mostEach = function(def, list)
		local by, best = {}, 0
		for _, m in ipairs(list) do
			local l = m[def.field]
			if type(l) == "table" then
				local once = {}
				for _, v in ipairs(l) do
					if type(v) == "string" and v ~= "" and not once[v] then
						once[v] = true
						by[v] = (by[v] or 0) + 1
						if by[v] > best then best = by[v] end
					end
				end
			end
		end
		return best
	end,
	night = function(_, list) return badges.nights(list) end,
	streak = function(_, list) return badges.streak(list) end,
}

-- Does this match count toward this badge? A bot's seat never (nor 2.1.0's Kid facts); a match on
-- one device only toward Throws and Matches; a badge with a season only in that season.
local function counts(def, m, season)
	if type(m) ~= "table" or m.bot == true or m.kid == true then return false end
	if m.where ~= "pitch" and m.where ~= "device" then return false end
	if m.where == "device" and not badges.DEVICE_FAMILIES[def.family] then return false end
	if def.season ~= nil then
		local want = def.season == "current" and season or def.season
		if type(want) ~= "string" or m.season ~= want then return false end
	end
	return true
end

-- The level a count reaches: 0 none, 1 Beginner, 2 Club, 3 Pro.
local function levelOf(def, n)
	local l = 0
	for i, need in ipairs(def.levels) do if n >= need then l = i end end
	return l
end

-- One player's badges from their stored facts, a list of seat records (one a match).
-- o.season: the season a badge scoped to "current" counts in (none: such a badge counts
-- nothing). Returns { badges = { { id, family, count, level, next }, ... }, levels,
-- adornment }: level "beginner", "club" or "pro" (absent before the first), next the count
-- the next level takes (absent at Pro), levels every level earned (Beginner, Club and Pro
-- each count one), adornment badges.adornment(levels).
function badges.count(matches, o)
	o = o or {}
	assert(type(matches) == "table", "badges.count: matches is a list of a player's facts")
	local out, total = {}, 0
	for _, def in ipairs(badges.DEFS) do
		local list = {}
		for _, m in ipairs(matches) do if counts(def, m, o.season) then list[#list + 1] = m end end
		local n = MEASURES[def.measure](def, list)
		local l = levelOf(def, n)
		total = total + l
		out[#out + 1] = { id = def.id, family = def.family, count = n, level = badges.LEVELS[l],
			next = def.levels[l + 1] }
	end
	return { badges = out, levels = total, adornment = badges.adornment(total) }
end

-- The king's adornment step from the levels earned: 0 none, 1 from 10, 2 from 30, 3 from 60.
function badges.adornment(levels)
	local step = 0
	if type(levels) == "number" then
		for i, at in ipairs(badges.ADORNMENTS) do if levels >= at then step = i end end
	end
	return step
end

local RANK = { beginner = 1, club = 2, pro = 3 }

-- { id = level } from a count (badges.count's result, its `badges` list) or a map already.
local function levelsOf(c)
	local out = {}
	if type(c) ~= "table" then return out end
	local list = c.badges ~= nil and c.badges or c
	if type(list) ~= "table" then return out end
	if #list > 0 then
		for _, b in ipairs(list) do
			if type(b) == "table" and badges.byId[b.id] and RANK[b.level] then out[b.id] = b.level end
		end
	else
		for id, l in pairs(list) do
			if type(id) == "string" and badges.byId[id] and RANK[l] then out[id] = l end
		end
	end
	return out
end

-- What is new from one count to the next: each badge whose level went up, in the order
-- badges.DEFS lists them: { changes = { { id, family, name, from?, to } }, adornment =
-- { from, to } }. A level that went down is not a change (a badge someone has been shown
-- is never taken away; the api keeps that). before and after: badges.count results, or
-- { id = level } maps.
function badges.diff(before, after)
	local b, a = levelsOf(before), levelsOf(after)
	local changes = {}
	local lb, la = 0, 0
	for _, def in ipairs(badges.DEFS) do
		local from, to = b[def.id], a[def.id]
		lb, la = lb + (RANK[from] or 0), la + (RANK[to] or 0)
		if to and (RANK[to] or 0) > (RANK[from] or 0) then
			changes[#changes + 1] = { id = def.id, family = def.family, name = def.name, from = from, to = to }
		end
	end
	return { changes = changes, adornment = { from = badges.adornment(lb), to = badges.adornment(la) } }
end

-- Every badge as a client shows it: { id, family, name, words, levels = { beginner, club,
-- pro }, season? }, the families and their names, the level names and the adornment steps.
function badges.list()
	local out = {}
	for _, d in ipairs(badges.DEFS) do
		out[#out + 1] = { id = d.id, family = d.family, name = d.name, words = d.words, season = d.season,
			levels = json.object { beginner = d.levels[1], club = d.levels[2], pro = d.levels[3] } }
	end
	return { badges = out, families = badges.FAMILIES, familyNames = json.object(badges.FAMILY_NAMES),
		levels = badges.LEVELS, levelNames = json.object(badges.LEVEL_NAMES), adornments = badges.ADORNMENTS }
end

-- ---------- kubbCall("badges.<name>") ----------

local R = {}
function R.list() return badges.list() end
function R.count(a)
	if type(a.matches) ~= "table" then error("badges.count: { matches = [ facts, ... ] }", 0) end
	return badges.count(a.matches, { season = a.season })
end
function R.diff(a) return badges.diff(a.before, a.after) end
function R.adornment(a)
	if type(a.levels) ~= "number" then error("badges.adornment: { levels = n }", 0) end
	return { step = badges.adornment(a.levels) }
end
function R.season(a)
	if a.date ~= nil then
		local s, why = badges.season(a.date)
		if not s then return { ok = false, why = why } end
		local r = badges.seasonDays(s)
		return { ok = true, season = s, start = r.start, ends = r.ends }
	end
	local r, why = badges.seasonDays(a.season)
	if not r then return { ok = false, why = why } end
	return { ok = true, season = a.season, start = r.start, ends = r.ends }
end
function R.verify(a) return tw.web.badgefacts.of(a, true) end
function R.facts(a) return tw.web.badgefacts.of(a) end

function badges.call(name, argText)
	local f = R[name]
	if not f then error("unknown call badges." .. tostring(name), 0) end
	local a = (argText and argText ~= "") and json.decode(argText) or {}
	if type(a) ~= "table" then error("badges." .. name .. ": the argument is not an object", 0) end
	return json.encode(f(a))
end

tw.web = tw.web or {}
tw.web.badges = badges
