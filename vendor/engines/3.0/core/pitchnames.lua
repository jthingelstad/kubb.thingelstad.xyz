-- Pitch names (2.1; docs/NAMES.md "Pitch names"; Jamie, 2026-12-08: "Pitches have generated
-- names, from a generator of their own, themed to the pitch's scene"). Pure: no playdate.*,
-- no math.random; a client passes its own draw, as for core/namegen.
--
-- A pitch's name is a first word and a second word from one scene's two lists, "Driftwood
-- Cove" on the Beach, "Frostbite Flats" in the Snow, "Crater Nine" on Mars, no longer than
-- pitchnames.max, neither word beginning with the other, and not a pair in `never`; or one
-- of the three house pitches' fixed names. The lists are the content policy, as the player
-- names' are (docs/NAMES.md section 5): `make names` writes every pitch name to
-- tests/names/pitch.txt, and the blocklist is checked against each.
--
-- A pitch keeps its name when its scene changes (the plan, "Pitch names"), so `valid` takes
-- a name made from any one scene's lists, whatever the pitch's scene is now. A name is text,
-- never an index.
--
--   pitchnames.SCENES                   the scene ids with lists, core/scenes' order
--   pitchnames.lists[scene]             { first = { word, ... }, second = { word, ... } }
--   pitchnames.house                    { beginner, club, pro }: the house pitches' names
--   pitchnames.roll(scene, rand, keep?) a name and its parts { scene, first, second }; keep
--                                       holds { first?, second? } (a word of that scene's list)
--   pitchnames.make(scene, parts)       the text, or nil and why ("scene", "word", "long",
--                                       "repeat", "never")
--   pitchnames.parse(text)              { scene, first, second }, { house = level }, or nil
--   pitchnames.valid(text)              parse(text) ~= nil
--   pitchnames.all(scene?)              every name of a scene (or of every scene), sorted
import "core/tw"
import "core/scenes"

local pitchnames = {}

-- The longest pitch name, in characters (every word is ASCII letters).
pitchnames.max = 18

-- Each scene's two lists. Words are one capitalised word of ASCII letters; order does not
-- matter. Places, not people: no real place's or team's name, nothing a scene's player
-- would not say aloud to a child.
pitchnames.lists = {
	day = { -- Park
		first = { "Acorn", "Bluebird", "Clover", "Daisy", "Elmwood", "Meadow", "Robin", "Sunny" },
		second = { "Commons", "Field", "Green", "Grove", "Hollow", "Lawn", "Park", "Square" },
	},
	beach = {
		first = { "Driftwood", "Kelp", "Pelican", "Sandpiper", "Seashell", "Starfish", "Sunset", "Tidepool" },
		second = { "Bay", "Cove", "Dunes", "Landing", "Point", "Sands", "Shore", "Strand" },
	},
	night = { -- Camping
		first = { "Campfire", "Cricket", "Ember", "Firefly", "Moonlit", "Owl", "Pinecone", "Starry" },
		second = { "Camp", "Clearing", "Glade", "Hollow", "Lodge", "Ridge", "Trail", "Woods" },
	},
	tournament = {
		first = { "Banner", "Bracket", "Champion", "Golden", "Medal", "Pennant", "Trophy", "Victory" },
		second = { "Acres", "Commons", "Fields", "Grounds", "Green", "Heath", "Lawns", "Park" },
	},
	court = {
		first = { "Baseline", "Corner", "Echo", "Rafter", "Rally", "Rebound", "Skylight", "Timber" },
		second = { "Arena", "Barn", "Court", "Dome", "Gym", "Hall", "Hangar", "House" },
	},
	snow = {
		first = { "Blizzard", "Frostbite", "Glacier", "Icicle", "Northwind", "Polar", "Sleigh", "Snowdrift" },
		second = { "Basin", "Fjord", "Flats", "Hollow", "Peak", "Ridge", "Summit", "Tundra" },
	},
	bw = { -- Black & White
		first = { "Chalk", "Charcoal", "Checker", "Domino", "Inkwell", "Pencil", "Silver", "Zebra" },
		second = { "Alley", "Corner", "Crossing", "Lane", "Row", "Square", "Street", "Studio" },
	},
	neon = { -- Techno
		first = { "Circuit", "Disco", "Laser", "Neon", "Pixel", "Strobe", "Synth", "Volt" },
		second = { "Arcade", "Deck", "Grid", "Hub", "Loop", "Plaza", "Tower", "Zone" },
	},
	mars = {
		first = { "Comet", "Crater", "Dusty", "Orbit", "Phobos", "Rocket", "Rover", "Rusty" },
		second = { "Base", "Canyon", "Mesa", "Nine", "Outpost", "Plateau", "Ridge", "Station" },
	},
}

-- The three house pitches' fixed names (the plan, "House pitches"). Proposed, for Jamie's
-- word (2026-12-08): each reads as a place at its level and is no generated name.
pitchnames.house = { beginner = "Sapling Meadow", club = "Clubhouse Green", pro = "Baseline Grounds" }
pitchnames.HOUSE_LEVELS = { "beginner", "club", "pro" }

-- Whole names that are never made, though each word is fine (docs/NAMES.md section 5).
pitchnames.never = {
	"Chalk Lane", -- run together: "klan"
}

pitchnames.SCENES = {}
for _, s in ipairs(tw.scenes.list) do
	if pitchnames.lists[s.id] then pitchnames.SCENES[#pitchnames.SCENES + 1] = s.id end
end

local sets = {}
local function setOf(scene, slot)
	local key = scene .. "/" .. slot
	if not sets[key] then
		local out = {}
		for _, w in ipairs(pitchnames.lists[scene][slot]) do out[w] = true end
		sets[key] = out
	end
	return sets[key]
end

local neverSet = nil
local function isNever(s)
	if not neverSet then
		neverSet = {}
		for _, x in ipairs(pitchnames.never) do neverSet[x] = true end
	end
	return neverSet[s] == true
end

local houseOf = {}
for level, name in pairs(pitchnames.house) do houseOf[name] = level end

-- The text for parts { first, second } on `scene`, or nil and why.
function pitchnames.make(scene, parts)
	if type(scene) ~= "string" or not pitchnames.lists[scene] then return nil, "scene" end
	if type(parts) ~= "table" then return nil, "word" end
	local a, b = parts.first, parts.second
	if type(a) ~= "string" or type(b) ~= "string" or not setOf(scene, "first")[a]
		or not setOf(scene, "second")[b] then
		return nil, "word"
	end
	local s = a .. " " .. b
	if #s > pitchnames.max then return nil, "long" end
	local la, lb = a:lower(), b:lower()
	if la:sub(1, #lb) == lb or lb:sub(1, #la) == la then return nil, "repeat" end
	if isNever(s) then return nil, "never" end
	return s
end

-- { scene, first, second } (the first scene, in SCENES' order, whose lists make it), or
-- { house = level } for a house pitch's name, or nil. Exact: one space, the words' capitals.
function pitchnames.parse(s)
	if type(s) ~= "string" then return nil end
	if houseOf[s] then return { house = houseOf[s] } end
	if #s > pitchnames.max then return nil end
	local a, b = s:match("^(%u%l+) (%u%l+)$")
	if not a then return nil end
	for _, scene in ipairs(pitchnames.SCENES) do
		local parts = { scene = scene, first = a, second = b }
		if pitchnames.make(scene, parts) == s then return parts end
	end
	return nil
end

function pitchnames.valid(s)
	return pitchnames.parse(s) ~= nil
end

-- A name for `scene` with the client's draw, rand(n) 1..n. keep = { first?, second? }: a
-- held word, kept when it is a word of that scene's list (else drawn). An open word is not
-- the one it replaces where another fits (keep.was = { first, second }: the name shown
-- before a spin). Returns the name and { scene, first, second }, or nil when nothing fits.
function pitchnames.roll(scene, rand, keep)
	assert(pitchnames.lists[scene], "pitchnames.roll: scene")
	assert(type(rand) == "function", "pitchnames.roll: rand")
	keep = keep or {}
	local was = keep.was or {}
	for pass = 1, 2 do
		for _ = 1, 40 do
			local parts = { scene = scene }
			for _, slot in ipairs { "first", "second" } do
				local w = keep[slot]
				if type(w) == "string" and setOf(scene, slot)[w] then
					parts[slot] = w
				else
					local pool = {}
					for _, x in ipairs(pitchnames.lists[scene][slot]) do
						if pass == 2 or x ~= was[slot] then pool[#pool + 1] = x end
					end
					if #pool == 0 then pool = pitchnames.lists[scene][slot] end
					parts[slot] = pool[rand(#pool)]
				end
			end
			local s = pitchnames.make(scene, parts)
			if s then return s, parts end
		end
	end
	return nil
end

-- Every name of a scene, sorted; with no scene, every scene's, sorted and once each.
function pitchnames.all(scene)
	local out, seen = {}, {}
	for _, sc in ipairs(scene and { scene } or pitchnames.SCENES) do
		for _, a in ipairs(pitchnames.lists[sc].first) do
			for _, b in ipairs(pitchnames.lists[sc].second) do
				local s = pitchnames.make(sc, { first = a, second = b })
				if s and not seen[s] then out[#out + 1], seen[s] = s, true end
			end
		end
	end
	table.sort(out)
	return out
end

tw.pitchnames = pitchnames
