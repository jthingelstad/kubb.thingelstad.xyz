-- Tags (3.0.2, docs/NAMES.md section 14): a player's or a pitch's tag, "#" and 8
-- characters, for example #K7QM3RXT. Names can be changed and are not unique (Jamie,
-- 2026-12-10), so a signed-in player and a lasting pitch each carry a tag that is both:
-- it never changes and no two share it. One pool serves players, pitches and games.
--
-- The api makes every tag and keeps them unique; the engine never makes one. It checks the
-- form alone and carries a pitch's tag in the document (pitch.setPitch, pitch.pitchOf). A
-- player's tag rides in their signed card, which the pitch server relays. Guests, bots and
-- Quick Pitches have none. A pitch's tag is not its code.
--
-- Pure like the core: no os, io or random; it reads what it is given.
import "core/tw"

local tags = {}

-- The alphabet: digits and capital letters less 0, 1, I, L, O and U, so a tag read aloud
-- or copied by hand has no look-alikes (and spells fewer words).
tags.ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ"
tags.LENGTH = 8
tags.PREFIX = "#"

local IN = {}
for i = 1, #tags.ALPHABET do IN[tags.ALPHABET:byte(i)] = true end

-- A tag in its one form, "#" and 8 characters of the alphabet, or nil. Takes it with or
-- without the "#" and in any case (ASCII letters only are upper-cased); refuses anything
-- else, white space included.
function tags.check(text)
	if type(text) ~= "string" then return nil end
	local body = text
	if body:sub(1, 1) == tags.PREFIX then body = body:sub(2) end
	if #body ~= tags.LENGTH then return nil end
	body = body:upper()
	for i = 1, #body do
		if not IN[body:byte(i)] then return nil end
	end
	return tags.PREFIX .. body
end

tw.tags = tags
