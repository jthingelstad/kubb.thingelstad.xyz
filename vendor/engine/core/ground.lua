-- The pitch as a place (1.8.0, built switched off: world.tune.ground; on for the web and the
-- iPhone through tune/faithful.lua). One pitch a match, made from a seed. Since 1.11.0 every
-- pitch is exactly flat, the plane z = 0: a pitch is its material, smooth patches of harder
-- and softer ground (and for grass thicker and thinner turf) that set the friction, bounce,
-- yield and the blades' drag the contact solver uses where a piece touches, and the things
-- standing on it (Mars's rocks, the Court's boards) (docs/notes/physics.md "The pitch").
-- Pure Lua: no playdate.*, no math.random; only + - * / and sqrt, so every client builds the
-- same pitch bit for bit.
--
--   ground.build(seed, shape, material)  a pitch: shape (core/scenes' entry .ground: the
--                       patches' scale and share, the obstacles) and material (a
--                       world.surfaces entry's .field: how much each property varies across
--                       the patches). Pitch coordinates are side A's world frame (x across,
--                       -2.5 .. 2.5; y along, 0 .. 8), the frame the notation's positions
--                       come from (notation.toPitch).
--   ground.get(seed, sceneId, surface)  the same, cached: the pitch a match plays on
--   ground.view(G, side)  the pitch as side's world frame has it (core/frame: side B's is
--                       the half turn about the pitch's centre); what a world reads its
--                       material through
--   ground.stuff(V, x, y)  the material there: hardness and thickness, each -1 .. 1
--   ground.describe(G, step)  a sampled grid for a client to draw (docs/CLIENTS.md)
--
-- The seeded fall, relief and Camping's roots (1.8.0 to 1.10.0) are gone: measured, they
-- moved a drilled kubb no more than a 0.1% change of release speed does (CHANGELOG 1.11.0).
-- A surface that does not exist (a synthetic scene) is other numbers through the same
-- mechanics, never a rule about outcomes.
import "core/tw"
import "core/scenes"

local floor = math.floor

local ground = {}

-- The grid the material is kept on (m), over the pitch and a margin round it (pieces end up
-- beyond the lines; outside the grid the field holds its edge's values). Symmetric about the
-- pitch's centre (0, 4), so side B's view is the same grid read backwards.
local X0, Y0, X1, Y1 = -3.5, -3.5, 3.5, 11.5
local M_STEP = 0.25
ground.M_STEP = M_STEP
ground.BOUNDS = { x0 = X0, y0 = Y0, x1 = X1, y1 = Y1 }
local MNX, MNY = floor((X1 - X0) / M_STEP + 0.5) + 1, floor((Y1 - Y0) / M_STEP + 0.5) + 1

-- A lattice value in -1 .. 1 for integer (ix, iy) and a seed (integer arithmetic wraps
-- the same on every 64-bit Lua 5.4).
local function lattice(ix, iy, s)
	local h = (ix * 0x1B873593 + iy * 0x5BD1E995 + s * 0x27D4EB2F) & 0xffffffff
	h = ((h ~ (h >> 15)) * 0x2C1B3C6D) & 0xffffffff
	h = ((h ~ (h >> 12)) * 0x297A2D39) & 0xffffffff
	h = h ~ (h >> 15)
	return (h & 0xffff) / 32767.5 - 1
end

-- Smooth value noise at (x, y) in lattice units: the lattice values blended with the
-- quintic fade, so the patches have no creases.
local function noise(x, y, s)
	local ix, iy = floor(x), floor(y)
	local fx, fy = x - ix, y - iy
	local u = fx * fx * fx * (fx * (fx * 6 - 15) + 10)
	local v = fy * fy * fy * (fy * (fy * 6 - 15) + 10)
	local a, b = lattice(ix, iy, s), lattice(ix + 1, iy, s)
	local c, d = lattice(ix, iy + 1, s), lattice(ix + 1, iy + 1, s)
	return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
end
ground.noise = noise

-- The pitch's seeds for its parts, from the one it was made with.
local function sub(seed, k)
	return ((seed * 0x9E3779B1) ~ (k * 0x85EBCA6B)) & 0x7fffffff
end

function ground.build(seed, shape, material)
	seed = math.tointeger(seed) or floor(seed)
	shape, material = shape or {}, material or {}
	local share = shape.patch or 0
	-- patched: whether any property of the material varies across this pitch (a world reads
	-- the material at each new contact only then)
	local patched = share > 0 and ((material.muVar or 0) ~= 0 or (material.eVar or 0) ~= 0
		or (material.digVar or 0) ~= 0 or (material.dragVar or 0) ~= 0)
	local G = {
		seed = seed, shape = shape, material = material, obstacles = shape.obstacles,
		flat = true, patched = patched,
		HARD = {}, THICK = {},
	}
	-- the material: hardness (a compacted, dry patch is hard; a watered or loose one soft)
	-- and for grass the turf's thickness, each a smooth field in -1 .. 1, times the scene's
	-- share of the surface's variation (shape.patch)
	local pscale = shape.patchScale or 1.5
	local s3, s4, s5, s6 = sub(seed, 4), sub(seed, 5), sub(seed, 6), sub(seed, 7)
	local HARD, THICK = G.HARD, G.THICK
	local i = 0
	for jy = 0, MNY - 1 do
		local y = Y0 + jy * M_STEP
		for jx = 0, MNX - 1 do
			local x = X0 + jx * M_STEP
			local hd, th = 0, 0
			if share > 0 then
				local a = noise(x / pscale, y / pscale, s3)
				local b = noise(x * 2.5 / pscale, y * 2.5 / pscale, s4)
				local c = noise(x / pscale, y / pscale, s5)
				local d = noise(x * 2.5 / pscale, y * 2.5 / pscale, s6)
				hd, th = share * (0.7 * a + 0.3 * b), share * (0.7 * c + 0.3 * d)
				if hd > 1 then hd = 1 elseif hd < -1 then hd = -1 end
				if th > 1 then th = 1 elseif th < -1 then th = -1 end
			end
			i = i + 1
			HARD[i], THICK[i] = hd, th
		end
	end
	G.views = { A = { G = G, flip = false }, B = { G = G, flip = true } }
	return G
end

function ground.view(G, side)
	if not G then return nil end
	return G.views[side == "B" and "B" or "A"]
end

-- Bilinear on a grid of nx by ny nodes at step, origin (X0, Y0); outside, its edge.
local function cell(x, y, step, nx, ny)
	local gx, gy = (x - X0) / step, (y - Y0) / step
	if gx < 0 then gx = 0 elseif gx > nx - 1 then gx = nx - 1 end
	if gy < 0 then gy = 0 elseif gy > ny - 1 then gy = ny - 1 end
	local ix, iy = floor(gx), floor(gy)
	if ix > nx - 2 then ix = nx - 2 end
	if iy > ny - 2 then iy = ny - 2 end
	return iy * nx + ix + 1, gx - ix, gy - iy
end

-- The material at (x, y) of view V's frame: hardness and thickness, -1 .. 1.
function ground.stuff(V, x, y)
	if V.flip then x, y = -x, 8 - y end
	local G = V.G
	local k, u, v = cell(x, y, M_STEP, MNX, MNY)
	local A, T = G.HARD, G.THICK
	local k2, k3, k4 = k + 1, k + MNX, k + MNX + 1
	local a, b, c = (1 - u) * (1 - v), u * (1 - v), (1 - u) * v
	local d = u * v
	return a * A[k] + b * A[k2] + c * A[k3] + d * A[k4], a * T[k] + b * T[k2] + c * T[k3] + d * T[k4]
end

local function marsRocks(G)
	-- Five separate strips inside the baselines, clear of the king and stakes.
	-- Their centres, dimensions and exposed heights come from the pitch seed; each stands
	-- on the flat ground.
	local rocks, s = {}, sub(G.seed, 8)
	local bands = { 1.2, 2.5, 3.35, 5.25, 6.75 }
	for i, y0 in ipairs(bands) do
		local x = 1.95 * lattice(i, 1, s)
		local y = y0 + 0.22 * lattice(i, 2, s)
		local size = (i == 2 or i == 4) and 0.13 or 0.047
		local hx = size * (1 + 0.3 * lattice(i, 3, s))
		local hy = size * (1 + 0.3 * lattice(i, 4, s))
		local hz = size * (0.7 + 0.2 * lattice(i, 5, s))
		rocks[i] = { id = "rock" .. i, kind = "rock", x = x, y = y, z = hz, hx = hx, hy = hy, hz = hz }
	end
	return rocks
end

-- The pitch a match plays on: from its seed, its scene's shape and its surface's
-- material (core/scenes.groundOf), cached (a session builds a world a throw; the pitch is
-- built once).
local cache, cacheN = {}, 0
function ground.get(seed, sceneId, surface)
	surface = surface or "grass"
	local key = tostring(seed) .. "|" .. tostring(sceneId) .. "|" .. surface
	local G = cache[key]
	if G then return G end
	local shape = tw.scenes.groundOf(sceneId, surface)
	local surf = tw.world.surfaces[surface]
	G = ground.build(seed, shape, surf and surf.field or {})
	G.scene, G.surface = sceneId, surface
	if sceneId == "mars" then G.obstacles = marsRocks(G) end
	if cacheN >= 8 then cache, cacheN = {}, 0 end
	cache[key], cacheN = G, cacheN + 1
	return G
end

local function round(v) return floor(v + 0.5) end

-- What a client draws (docs/CLIENTS.md "1.11.0"): the material sampled every `step` m
-- (0.25 unless given) over the grid's bounds, in pitch coordinates (side A's frame), rows
-- along y from y0, each row x0 .. x1: hardness and thickness in hundredths (-100 .. 100).
-- Integers, so it is small as JSON and the same on every client. The pitch never changes
-- during a match, so one read serves the whole match. The pitch is flat: `flat` is always
-- true, `top` and `bottom` 0, and `h`, `slopeX` and `slopeY` (heights in mm and the slope's
-- two parts in mm a metre, 1.8.0 to 1.10.0) are kept as zeros, one a sample, so a client
-- written for 1.10 draws it unchanged.
function ground.describe(G, step)
	step = step or 0.25
	local V = ground.view(G, "A")
	local nx = floor((X1 - X0) / step + 0.5) + 1
	local ny = floor((Y1 - Y0) / step + 0.5) + 1
	local h, sx, sy, hard, thick = {}, {}, {}, {}, {}
	local i = 0
	for jy = 0, ny - 1 do
		local y = Y0 + jy * step
		for jx = 0, nx - 1 do
			local x = X0 + jx * step
			local hd, th = ground.stuff(V, x, y)
			i = i + 1
			h[i], sx[i], sy[i] = 0, 0, 0
			hard[i], thick[i] = round(hd * 100), round(th * 100)
		end
	end
	return {
		seed = G.seed, scene = G.scene, surface = G.surface, flat = true, obstacles = G.obstacles,
		x0 = X0, y0 = Y0, step = step, nx = nx, ny = ny,
		top = 0, bottom = 0,
		h = h, slopeX = sx, slopeY = sy, hard = hard, thick = thick,
	}
end

tw.ground = ground
