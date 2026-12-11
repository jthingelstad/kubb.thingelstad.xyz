-- The pitch's calls behind the engine's one door (docs/PITCH.md "The calls"):
-- kubbCall("pitch.<name>", argsJson) -> '{"value": ...}'. "room.<name>" is the old
-- spelling (before 0.13) and reaches the same call. Every argument is a named field
-- of one JSON object; the result is always an object with one key, `value` (null where
-- the JavaScript returns undefined or null: a reducer's "change nothing"), so a document
-- that happens to hold a key named `error` is never mistaken for a failure. Arguments are
-- read with json.decode(text, true): nulls, empty objects and empty arrays come back as
-- they were sent, and the result is written by the engine's deterministic encoder.
-- Needs no session, tune or match: a client may call these before or without `new`.
import "core/tw"
import "version"
import "session/json"
import "pitch/js"
import "pitch/lobby"
import "pitch/seats"
import "pitch/sync"
import "pitch/engines"
import "core/pitchnames"
import "core/throwplan"

local json, js, lobby, seats, sync = tw.web.json, tw.shared.js, tw.shared.lobby, tw.shared.seats, tw.shared.sync
local engines = tw.shared.engines
local object, NULL = json.object, json.null

local R = {}

local function pitchFields()
	local out = {}
	for i, f in ipairs(lobby.PITCH_FIELDS) do out[i] = object { key = f.key, at = f.at } end
	return out
end

-- Every constant a client needs, as the JavaScript exports them, and the engine's own.
function R.constants()
	local options = {}
	for i, row in ipairs(lobby.MATCH_OPTIONS) do
		local choices = {}
		for j, c in ipairs(row[3]) do choices[j] = { c[1], c[2] } end
		options[i] = { row[1], row[2], choices }
	end
	local defaults = object {}
	for k, v in pairs(lobby.OPTION_DEFAULTS) do defaults[k] = v end
	return object {
		DOC_VERSION = lobby.DOC_VERSION, TEAM_MAX = lobby.TEAM_MAX, SEATS = lobby.SEATS,
		SIDES = { "A", "B" }, NAME_MAX = lobby.NAME_MAX, OPTION_DEFAULTS = defaults,
		MATCH_OPTIONS = options, LEVELS = { table.unpack(lobby.LEVELS) }, LOG_BUDGET = lobby.LOG_BUDGET,
		REPLAY_VERSION = lobby.REPLAY_VERSION, CLIENT = sync.CLIENT, WITH_BYTES = sync.WITH_BYTES,
		ENGINE = lobby.ENGINE, SEAT_LEVELS = { table.unpack(lobby.SEAT_LEVELS) },
		THROW_LEVELS = { table.unpack(tw.plan.THROW_LEVELS) },   -- a person's (me.throw), since 1.3
		SERIES = { table.unpack(lobby.SERIES) },   -- best of (since 1.13.1)
		-- (3.0) the pitch's fields and where the document keeps them, and the game's options
		PITCH_FIELDS = pitchFields(), GAME_OPTIONS = { table.unpack(lobby.GAME_OPTIONS) },
	}
end

-- lobby.js
function R.cleanOptions(a) return lobby.cleanOptions(a.options) end
function R.optionsOf(a) return lobby.optionsOf(a.doc) end
function R.optionLabel(a) return lobby.optionLabel(a.key, a.value) end
function R.optionRows(a) return lobby.optionRows(a.scene, a.pitch == true) end
function R.cleanName(a) return lobby.cleanName(a.name) end
function R.lobbyOf(a) return lobby.lobbyOf(a.doc) end
function R.sideOf(a) return lobby.sideOf(a.doc, a.id) end
function R.joinTeam(a) return lobby.joinTeam(a.doc, a.id, a.side) end
function R.setOptions(a) return lobby.setOptions(a.doc, a.options) end
function R.setAccess(a) return lobby.setAccess(a.doc, a.open) end
-- the pitch's own fields (since 3.0)
function R.pitchOf(a) return lobby.pitchOf(a.doc) end
function R.setPitch(a) return lobby.setPitch(a.doc, a.pitch) end
function R.openListing(a) return lobby.openListing(a.doc, a.members, a.over) end
function R.pruneTeams(a) return lobby.pruneTeams(a.doc, a.present) end
function R.lineup(a) return lobby.lineup(a.doc, a.members, a.engine, a.botNames) end
-- computer seats (since 0.17)
function R.addComputer(a) return lobby.addComputer(a.doc, a.side, a.level, a.seed, a.name) end
function R.setComputerLevel(a) return lobby.setComputerLevel(a.doc, a.id, a.level) end
function R.moveComputer(a) return lobby.moveComputer(a.doc, a.id, a.side, a.index) end
function R.removeComputer(a) return lobby.removeComputer(a.doc, a.id) end
function R.isSeat(a) return lobby.isSeat(a.id) end
function R.matchOptions(a) return lobby.matchOptions(a.doc, a.lineup, a.seed, a.start) end
function R.startCheck(a) return lobby.startCheck(a.players, a.members, a.host, js.truthy(a.lenient), a.doc) end
function R.startMatch(a)
	return lobby.startMatch(a.doc, { snap = a.snap, hash = a.hash, players = a.players, cpu = a.cpu, host = a.host,
		setup = a.setup, members = a.members, lenient = js.truthy(a.lenient) })
end
function R.commitAction(a)
	return lobby.commitAction(a.doc, { n = a.n, seq = a.seq, snap = a.snap, hash = a.hash, action = a.action,
		over = a.over })
end
function R.replayOf(a) return lobby.replayOf(a.match) end
function R.isReplay(a) return lobby.isReplay(a.replay) end
function R.backToLobby(a) return lobby.backToLobby(a.doc, a.n, a.win, a.again == true) end
-- best of and play again (since 1.13.1)
function R.seriesOf(a) return lobby.seriesOf(a.doc, a.win) end
function R.mayPlay(a) return lobby.mayPlay(a.engine, a.match, js.truthy(a.lenient)) end
-- several engines in one pitch (pitch/engines.lua, since 0.8.1)
function R.engineFor(a) return engines.engineFor(a.doc, a.members, a.host, a.me, a.carries) end
function R.carried(a) return engines.carried(a.me) end
function R.announce(a) return engines.announce(a.carries, a.engine) end
function R.speakAs(a) return engines.speakAs(a.members, a.engine) end
function R.compareEngines(a) return engines.compare(lobby.majorMinor(a.a), lobby.majorMinor(a.b)) end
-- seats.js
function R.teamIds(a) return seats.teamIds(a.ctx, a.side) end
function R.actorsFor(a) return seats.actorsFor(a.need, a.ctx) end
function R.mayAct(a) return seats.mayAct(a.need, a.ctx, a.me) end
function R.shownActor(a) return seats.shownActor(a.need, a.ctx) end
function R.controlFor(a) return seats.controlFor(a.ctx, a.me, a.need) end
function R.sameControl(a) return seats.sameControl(a.a, a.b) end
function R.playingSide(a) return seats.playingSide(a.ctx, a.me) end
function R.nextHost(a) return seats.nextHost(a.members, a.host) end
-- sync.js
-- (1.5.0) verify = true: "rebuild" where it said "adopt" for another's snapshot
function R.decide(a)
	if js.truthy(a.verify) then return sync.decide(a["local"], a.doc, a.with, a.mine, { verify = true }) end
	return sync.decide(a["local"], a.doc, a.with, a.mine)
end
-- (1.5.0) What this engine offers a shared match (docs/PITCH.md "A match you do not have to
-- trust"): every player of a match runs its major.minor, so a feature the match's engine
-- lists is one every player has.
function R.features()
	return object { applyFrom = true, rebuild = true, togoBlind = true, reasons = true, snapshotEngine = true,
		decideVerify = true, series = true, pitchFixed = true, engine = lobby.ENGINE }
end
function R.rider(a) return sync.rider(a.n, a.seq, a.action, a.bytes, a.client, a.engine) end
function R.asciiSize(a) return js.asciiSize(a.value) end

-- (2.1) A pitch's name (core/pitchnames, docs/NAMES.md "Pitch names"), drawn from the
-- client's seed with the engine's own stream (plan.rng), so a seed gives one name on every
-- client. pitch.name { scene, seed, parts?, lock? }: parts { first, second } is the name the
-- maker sees now and lock the slots to hold (0 the first word, 1 the second); an open word
-- is not the one it replaces where another fits. -> { name, scene, parts = { first, second } },
-- or null when the scene has no lists or the held words make no name. A scene the engine
-- does not know, or a seed that is not a whole number, is null too (a reducer's "nothing").
function R.name(a)
	local pn = tw.pitchnames
	local scene, seed = a.scene, a.seed
	if type(scene) ~= "string" or not pn.lists[scene] then return nil end
	if not (type(seed) == "number" and seed == math.floor(seed) and math.abs(seed) < 2 ^ 53) then return nil end
	local r = tw.plan.rng(seed)
	local function rand(n)
		local k = math.floor(r.next() * n) + 1
		if k > n then k = n end
		return k
	end
	local keep = {}
	if json.isObject(a.parts) then
		keep.was = { first = a.parts.first, second = a.parts.second }
		if json.isArray(a.lock) then
			for _, i in ipairs(a.lock) do
				if i == 0 then keep.first = a.parts.first elseif i == 1 then keep.second = a.parts.second end
			end
		end
	end
	local text, parts = pn.roll(scene, rand, keep)
	if not text then return nil end
	return object { name = text, scene = scene, parts = object { first = parts.first, second = parts.second } }
end
-- (2.1) Is `name` a pitch's name: one scene's words (any scene: a pitch keeps its name when
-- its scene changes) or a house pitch's? -> { ok, scene, house, typed }: scene the first scene
-- whose words make it, house the level ("beginner", "club", "pro") of a house pitch's name;
-- null where not. (3.0.1) typed: true when it is not a made name but one a maker may type
-- (core/typednames, names.typed), which is ok too; its why is names.typed's.
function R.checkName(a)
	local p = tw.pitchnames.parse(a.name)
	local typed = p == nil and tw.typednames.valid("pitch", a.name)
	return object { ok = p ~= nil or typed, scene = p and p.scene or NULL, house = p and p.house or NULL,
		typed = typed }
end
-- (2.1) The house pitches' fixed names: { beginner, club, pro }.
function R.houseNames()
	local h = tw.pitchnames.house
	return object { beginner = h.beginner, club = h.club, pro = h.pro }
end

local pitch = {}
pitch.calls = R

-- One call: its name (without the prefix), its argument text and the prefix it was made
-- with ("pitch", or "room", the old spelling; errors name the call as it was made).
-- Returns the result text.
function pitch.call(name, argText, prefix)
	local said = (prefix or "pitch") .. "." .. tostring(name)
	local f = R[name]
	if not f then error("unknown call " .. said, 0) end
	local a = (argText and argText ~= "") and json.decode(argText, true) or object {}
	if not json.isObject(a) then
		if json.isArray(a) and next(a) == nil then a = object {} else error(said .. ": the argument is not an object", 0) end
	end
	local v = f(a)
	if v == nil then v = NULL end
	return json.encode(object { value = v })
end

tw.shared = tw.shared or {}
tw.shared.api = pitch
