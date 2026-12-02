-- The pitch as a place (1.8.0, built switched off: world.tune.ground; on for the web and the
-- iPhone through tune/faithful.lua). One pitch a match, made from a seed: its shape, a
-- height field the pieces stand on and meet (core/collide's groundField: each point's
-- height and its real local normal), and its material, smooth patches of harder and
-- softer ground (and for grass thicker and thinner turf) that set the friction, bounce,
-- yield and the blades' drag the contact solver uses where a piece touches
-- (docs/notes/physics.md "The pitch"). Pure Lua: no playdate.*, no math.random; only
-- + - * / and sqrt, so every client builds the same pitch bit for bit.
--
--   ground.build(seed, shape, material)  a pitch: shape (core/scenes' entry .ground: the
--                       slope, relief and their scales, the patches' scale and share) and
--                       material (a world.surfaces entry's .field: how much each property
--                       varies across the patches). Pitch coordinates are side A's world
--                       frame (x across, -2.5 .. 2.5; y along, 0 .. 8), the frame the
--                       notation's positions come from (notation.toPitch).
--   ground.get(seed, sceneId, surface)  the same, cached: the pitch a match plays on
--   ground.view(G, side)  the pitch as side's world frame has it (core/frame: side B's is
--                       the half turn about the pitch's centre); what a world is given
--   ground.at(V, x, y)  height (m), its slope (dh/dx, dh/dy), at a point of V's frame
--   ground.stuff(V, x, y)  the material there: hardness and thickness, each -1 .. 1
--   ground.describe(G, step)  a sampled grid for a client to draw (docs/CLIENTS.md)
--
-- A pitch is a material-and-shape description that the ordinary contact maths consume:
-- the shape is geometry, the material the coefficients of each contact. A surface that
-- does not exist (a synthetic scene) is other numbers through the same mechanics, never
-- a rule about outcomes. What it cannot express yet (a force a surface exerts on pieces
-- near it) is in docs/notes/physics.md "The pitch".
import "core/tw"
import "core/scenes"

local sqrt, floor = math.sqrt, math.floor

local ground = {}

-- The grid the field is kept on (m): heights at H_STEP, the material at
-- M_STEP, over the pitch and a margin round it (pieces end up beyond the lines; outside
-- the grid the field holds its edge's values). Symmetric about the pitch's centre (0, 4),
-- so side B's view is the same grid read backwards.
local X0, Y0, X1, Y1 = -3.5, -3.5, 3.5, 11.5
local H_STEP, M_STEP = 0.1, 0.25
ground.H_STEP, ground.M_STEP = H_STEP, M_STEP
ground.BOUNDS = { x0 = X0, y0 = Y0, x1 = X1, y1 = Y1 }
local HNX, HNY = floor((X1 - X0) / H_STEP + 0.5) + 1, floor((Y1 - Y0) / H_STEP + 0.5) + 1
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

-- Smooth value noise at (x, y) in lattice units, and its derivatives: the lattice values
-- blended with the quintic fade (its slope and curvature are continuous), so the ground
-- has no creases.
local function noise(x, y, s)
	local ix, iy = floor(x), floor(y)
	local fx, fy = x - ix, y - iy
	local u = fx * fx * fx * (fx * (fx * 6 - 15) + 10)
	local v = fy * fy * fy * (fy * (fy * 6 - 15) + 10)
	local du = 30 * fx * fx * (fx - 1) * (fx - 1)
	local dv = 30 * fy * fy * (fy - 1) * (fy - 1)
	local a, b = lattice(ix, iy, s), lattice(ix + 1, iy, s)
	local c, d = lattice(ix, iy + 1, s), lattice(ix + 1, iy + 1, s)
	local k = a - b - c + d
	return a + (b - a) * u + (c - a) * v + k * u * v, du * ((b - a) + k * v), dv * ((c - a) + k * u)
end
ground.noise = noise

-- The pitch's seeds for its parts, from the one it was made with.
local function sub(seed, k)
	return ((seed * 0x9E3779B1) ~ (k * 0x85EBCA6B)) & 0x7fffffff
end

-- Buried roots at a wooded sideline lift the soil above them. A smooth tapered
-- ridge follows a bent centreline from the sideline toward the middle. Build it
-- into the height grid once, so drawing, placement and contact see the same rise.
local function forestRoots(seed)
	local s, roots = sub(seed, 9), {}
	local n = lattice(0, 1, s) < 0 and 1 or 2
	for i = 1, n do
		local side = lattice(i, 2, s) < 0 and -1 or 1
		roots[i] = {
			side = side, y = (i == 1 and 2.2 or 5.8) + 1.25*lattice(i, 3, s),
			length = 2.1 + 0.55*lattice(i, 4, s), skew = 0.65*lattice(i, 5, s),
			bend = 0.25*lattice(i, 6, s), width = 0.24 + 0.035*lattice(i, 7, s),
			height = 0.014 + 0.004*lattice(i, 8, s),
		}
	end
	return roots
end

local function rootRise(roots, x, y)
	local rise = 0
	for _, r in ipairs(roots) do
		local t = (2.7 - r.side*x) / r.length
		if t > 0 and t < 1 then
			local taper = 4*t*(1-t)
			local centre = r.y + r.skew*t + r.bend*taper
			local across = (y-centre) / r.width
			if math.abs(across) < 1 then
				local profile = taper * (1-across*across)
				rise = rise + r.height * profile*profile
			end
		end
	end
	return rise
end

-- A flat pitch of uniform material: the shape and material Techno's floor has, and what a
-- shape of all zeros gives.
local function isFlat(shape)
	return (shape.slope or 0) == 0 and (shape.relief or 0) == 0 and not shape.roots
end

function ground.build(seed, shape, material)
	seed = math.tointeger(seed) or floor(seed)
	shape, material = shape or {}, material or {}
	local G = {
		seed = seed, shape = shape, material = material, obstacles = shape.obstacles,
		flat = isFlat(shape),
		H = {}, HARD = {}, THICK = {},
		top = 0, bottom = 0,
	}
	local slope, relief = shape.slope or 0, shape.relief or 0
	local scale, fine, fineScale = shape.scale or 1.2, shape.fine or 0.3, shape.fineScale or 0.35
	-- the fall: one direction across the whole pitch (a pitch drains one way), from the seed
	local ax, ay = lattice(1, 2, sub(seed, 1)), lattice(3, 4, sub(seed, 1))
	local al = sqrt(ax * ax + ay * ay)
	if al < 1e-6 then ax, ay, al = 1, 0, 1 end
	local fx, fy = slope * ax / al, slope * ay / al
	local s1, s2 = sub(seed, 2), sub(seed, 3)
	local top, bottom = -1e9, 1e9
	local H = G.H
	local roots = shape.roots and forestRoots(seed)
	local i = 0
	for jy = 0, HNY - 1 do
		local y = Y0 + jy * H_STEP
		for jx = 0, HNX - 1 do
			local x = X0 + jx * H_STEP
			local h = fx * x + fy * (y - 4)
			if relief > 0 then
				local n1 = noise(x / scale, y / scale, s1)
				local n2 = noise(x / fineScale, y / fineScale, s2)
				local a1, a2 = relief * (1 - fine), relief * fine
				h = h + a1 * n1 + a2 * n2
			end
			if roots then h = h + rootRise(roots, x, y) end
			i = i + 1
			H[i] = h
			if h > top then top = h end
			if h < bottom then bottom = h end
		end
	end
	G.top, G.bottom = top, bottom
	-- the material: hardness (a compacted, dry patch is hard; a watered or loose one soft)
	-- and for grass the turf's thickness, each a smooth field in -1 .. 1, times the scene's
	-- share of the surface's variation (shape.patch)
	local pscale = shape.patchScale or 1.5
	local share = shape.patch or 0
	local s3, s4, s5, s6 = sub(seed, 4), sub(seed, 5), sub(seed, 6), sub(seed, 7)
	local HARD, THICK = G.HARD, G.THICK
	i = 0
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
	G.views = { A = { G = G, flip = false, top = top }, B = { G = G, flip = true, top = top } }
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

-- Whole-box support (core/terrainsupport) on the scenes that ask for it: lazily filled tile
-- bounds over the height grid. stretch bounds |n| / n_z over the pitch's steepest cell.
function ground.prepareBoxSupport(G)
	local range = (G.top - G.bottom) / H_STEP
	G.support = {
		top = {}, xmin = {}, xmax = {}, ymin = {}, ymax = {},
		stretch = sqrt(1 + 2 * range * range),
	}
end

-- The height and slope at (x, y) of view V's frame.
function ground.at(V, x, y)
	local flip = V.flip
	if flip then x, y = -x, 8 - y end
	local G = V.G
	local k, u, v = cell(x, y, H_STEP, HNX, HNY)
	local H = G.H
	local k2, k3, k4 = k + 1, k + HNX, k + HNX + 1
	local a, b, c = (1 - u) * (1 - v), u * (1 - v), (1 - u) * v
	local d = u * v
	local h00, h10, h01, h11 = H[k], H[k2], H[k3], H[k4]
	local h = a * h00 + b * h10 + c * h01 + d * h11
	-- Differentiate the same bilinear patch used for the contact height. The
	-- continuation outside an edge holds the height constant in that direction.
	local gx = ((1 - v) * (h10 - h00) + v * (h11 - h01)) / H_STEP
	local gy = ((1 - u) * (h01 - h00) + u * (h11 - h10)) / H_STEP
	if x < X0 or x > X1 then gx = 0 end
	if y < Y0 or y > Y1 then gy = 0 end
	if flip then gx, gy = -gx, -gy end
	return h, gx, gy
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
	-- Their centres, dimensions and exposed heights come from the pitch seed.
	local rocks, s = {}, sub(G.seed, 8)
	local bands = { 1.2, 2.5, 3.35, 5.25, 6.75 }
	for i, y0 in ipairs(bands) do
		local x = 1.95 * lattice(i, 1, s)
		local y = y0 + 0.22 * lattice(i, 2, s)
		local size = (i == 2 or i == 4) and 0.13 or 0.047
		local hx = size * (1 + 0.3 * lattice(i, 3, s))
		local hy = size * (1 + 0.3 * lattice(i, 4, s))
		local hz = size * (0.7 + 0.2 * lattice(i, 5, s))
		rocks[i] = { id = "rock" .. i, kind = "rock", x = x, y = y,
			z = ground.at(G.views.A, x, y) + hz, hx = hx, hy = hy, hz = hz }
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
	if sceneId == "mars" then G.obstacles = marsRocks(G)
	elseif sceneId == "beach" and surface == "sand" then
		ground.prepareBoxSupport(G)
	end
	if cacheN >= 8 then cache, cacheN = {}, 0 end
	cache[key], cacheN = G, cacheN + 1
	return G
end

local function round(v) return floor(v + 0.5) end

-- What a client draws (docs/CLIENTS.md "The pitch"): the field sampled every `step` m
-- (0.25 unless given) over the grid's bounds, in pitch coordinates (side A's frame), rows
-- along y from y0, each row x0 .. x1: heights in mm, the slope's two parts in mm a metre,
-- hardness and thickness in hundredths (-100 .. 100). Integers, so it is small as JSON
-- and the same on every client. The pitch never changes during a match, so one read
-- serves the whole match.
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
			local hh, gx, gy = ground.at(V, x, y)
			local hd, th = ground.stuff(V, x, y)
			i = i + 1
			h[i], sx[i], sy[i] = round(hh * 1000), round(gx * 1000), round(gy * 1000)
			hard[i], thick[i] = round(hd * 100), round(th * 100)
		end
	end
	return {
		seed = G.seed, scene = G.scene, surface = G.surface, flat = G.flat, obstacles = G.obstacles,
		x0 = X0, y0 = Y0, step = step, nx = nx, ny = ny,
		top = round(G.top * 1000), bottom = round(G.bottom * 1000),
		h = h, slopeX = sx, slopeY = sy, hard = hard, thick = thick,
	}
end

tw.ground = ground
