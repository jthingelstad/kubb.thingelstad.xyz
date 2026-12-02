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

local sqrt, floor, ceil, min, max = math.sqrt, math.floor, math.ceil, math.min, math.max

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

-- Build the print into a nested grid. Fine nodes align with the background
-- grid every five samples, so their sum is bilinear in each physical cell.
local PRINT_RADIUS, PRINT_STEP = 0.16, H_STEP / 5
ground.PRINT_STEP = PRINT_STEP
-- Only a field using whole-box support keeps these lazily filled tile arrays.
function ground.prepareBoxSupport(G)
	local range = (G.top - G.bottom) / PRINT_STEP
	G.support = {
		top = {}, xmin = {}, xmax = {}, ymin = {}, ymax = {},
		h = {}, dx = {}, dy = {}, cross = {}, stretch = sqrt(1 + 2 * range * range),
	}
end
local function soleBowl(u, v, width, length, depth)
	local a, b = u / width, v / length
	local lip = 1 - a * a - b * b
	return lip > 0 and -depth * lip * lip or 0
end

local function buildPrint(p)
	local ix = floor((p.x - PRINT_RADIUS - X0) / PRINT_STEP)
	local iy = floor((p.y - PRINT_RADIUS - Y0) / PRINT_STEP)
	p.x0, p.y0 = X0 + ix * PRINT_STEP, Y0 + iy * PRINT_STEP
	p.nx = ceil((p.x + PRINT_RADIUS - X0) / PRINT_STEP) - ix + 1
	p.ny = ceil((p.y + PRINT_RADIUS - Y0) / PRINT_STEP) - iy + 1
	p.delta = {}
	for j = 0, p.ny - 1 do
		local dy = p.y0 + j * PRINT_STEP - p.y
		for i = 0, p.nx - 1 do
			local dx = p.x0 + i * PRINT_STEP - p.x
			local u, v = dx * p.fy - dy * p.fx, dx * p.fx + dy * p.fy
			p.delta[#p.delta + 1] = soleBowl(u, v + 0.060, 0.045, 0.064, p.heel)
				+ soleBowl(u - p.ballOffset, v - 0.045, 0.057, 0.084, p.ball)
		end
	end
end

local function gridIndex(t)
	local nearest = floor(t + 0.5)
	-- The half-turn can move a coordinate a few ulps. At a knot, take
	-- the derivative of the cell in the increasing pitch direction.
	return math.abs(t - nearest) < 1e-12 and nearest or t
end

-- Interpolate only the depression. Its outer rows are zero, so the height
-- follows the original background continuously at all four sides.
local function printAt(p, x, y)
	local u, v = gridIndex((x - p.x0) / PRINT_STEP), gridIndex((y - p.y0) / PRINT_STEP)
	if u < 0 or v < 0 or u >= p.nx - 1 or v >= p.ny - 1 then return 0, 0, 0 end
	local i, j = floor(u), floor(v)
	u, v = u - i, v - j
	local k = 1 + j * p.nx + i
	local h = p.delta
	local a, b, c, d = h[k], h[k + 1], h[k + p.nx], h[k + p.nx + 1]
	return (1 - v) * ((1 - u) * a + u * b) + v * ((1 - u) * c + u * d),
		((1 - v) * (b - a) + v * (d - c)) / PRINT_STEP,
		((1 - u) * (c - a) + u * (d - b)) / PRINT_STEP
end

-- A short walk on the pristine Beach pitch. Dimensions, pace and depths are
-- design estimates in metres. Each step alternates across the trail and toes
-- out slightly. The overlapping heel and forefoot bowls leave a shallow waist.
local function beachFootprints(G)
	local s = sub(G.seed, 10)
	local x, y = 1.05 * lattice(0, 1, s), 4 + 1.20 * lattice(0, 2, s)
	local ax = 0.45 + 0.20 * lattice(0, 3, s)
	if lattice(0, 4, s) < 0 then ax = -ax end
	local ay = lattice(0, 5, s) < 0 and -1 or 1
	local length = sqrt(ax * ax + ay * ay)
	ax, ay = ax / length, ay / length
	local pace = 0.56 + 0.045 * lattice(0, 6, s)
	local foot = lattice(0, 7, s) < 0 and -1 or 1
	local prints, cells = {}, {}
	for i = 1, 6 do
		local stride = (i - 3.5) * pace + 0.016 * lattice(i, 1, s)
		local across = foot * (0.085 + 0.012 * lattice(i, 2, s))
		local toe = foot * (0.14 + 0.05 * lattice(i, 3, s))
		local norm = sqrt(1 + toe * toe)
		local p = {
			x = x + stride * ax + across * ay, y = y + stride * ay - across * ax,
			fx = (ax + toe * ay) / norm, fy = (ay - toe * ax) / norm,
			ballOffset = -foot * 0.009,
			heel = 0.010 + 0.002 * lattice(i, 4, s), ball = 0.005 + 0.001 * lattice(i, 5, s),
		}
		buildPrint(p)
		prints[i], foot = p, -foot
		-- Index the small affected area on the existing height cells. The
		-- background nodes are left intact, including those under a print.
		local ix0, iy0 = floor((p.x - PRINT_RADIUS - X0) / H_STEP), floor((p.y - PRINT_RADIUS - Y0) / H_STEP)
		local ix1, iy1 = floor((p.x + PRINT_RADIUS - X0) / H_STEP), floor((p.y + PRINT_RADIUS - Y0) / H_STEP)
		for iy = iy0, iy1 do
			for ix = ix0, ix1 do
				local k = iy * HNX + ix + 1
				local list = cells[k]
				if not list then list = {}; cells[k] = list end
				list[#list + 1] = p
				local H = G.H
				G.bottom = min(G.bottom, min(H[k], H[k + 1], H[k + HNX], H[k + HNX + 1]) - p.heel - p.ball)
			end
		end
	end
	G.footprints, G.footprintCells = prints, cells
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
	local prints = G.footprintCells and G.footprintCells[k]
	if prints then
		-- A fine knot can also be a background knot. Use the same side
		-- of both patches for the contact normal in either player frame.
		u, v = gridIndex(u), gridIndex(v)
		if u == 1 or v == 1 then
			if u == 1 then k, u = k + 1, 0 end
			if v == 1 then k, v = k + HNX, 0 end
			h00, h10, h01, h11 = H[k], H[k + 1], H[k + HNX], H[k + HNX + 1]
			prints = G.footprintCells[k]
		end
	end
	-- Differentiate the same bilinear patch used for the contact height. The
	-- continuation outside an edge holds the height constant in that direction.
	local gx = ((1 - v) * (h10 - h00) + v * (h11 - h01)) / H_STEP
	local gy = ((1 - u) * (h01 - h00) + u * (h11 - h10)) / H_STEP
	if x < X0 or x > X1 then gx = 0 end
	if y < Y0 or y > Y1 then gy = 0 end
	if prints then
		for i = 1, #prints do
			local dh, dx, dy = printAt(prints[i], x, y)
			h, gx, gy = h + dh, gx + dx, gy + dy
		end
	end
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
		beachFootprints(G)
		ground.prepareBoxSupport(G)
	end
	if cacheN >= 8 then cache, cacheN = {}, 0 end
	cache[key], cacheN = G, cacheN + 1
	return G
end

-- The match owns only its permanent depressions. The shape, material and initial
-- heights are shared by seed. Adjust the original height grid, so collision,
-- drawing and both players get the same bilinear height and normal.
local WEAR_STEP = 0.002
local GRASS_LAYER = 0.030 -- modelled thickness of thatch and mat, m
local RETAINED = 5 / 7    -- residual / peak displacement in the field-plunger press
ground.retained = RETAINED
local MAX_LEVEL = floor(GRASS_LAYER * RETAINED / WEAR_STEP + 0.5)
local WEAR_COUNT = HNX * HNY
local HEX = "0123456789abcdef"
local INVALID_LEVEL = "[^" .. HEX:sub(1, MAX_LEVEL + 1) .. "]"

-- A loose layer on the Beach. One unit removes 2 mm at a 10 cm sample and
-- distributes exactly the same volume among four neighbouring samples.
-- Keep the two outside rows in reserve, so every changed sample integrates
-- over the same area even next to the edge of the simulated patch.
local function canExcavate(k)
	local x, y = (k-1)%HNX, (k-1)//HNX
	return x >= 2 and x < HNX-2 and y >= 2 and y < HNY-2
end

local function sandHeight(G, k)
	local d = G.wear
	local rim = (d[k-1] or 0)+(d[k+1] or 0)+(d[k-HNX] or 0)+(d[k+HNX] or 0)
	G.H[k] = G.base.H[k]+WEAR_STEP*(rim/4-(d[k] or 0))
	local column, row = (k-1)%HNX, (k-1)//HNX
	-- The four bilinear tiles incident on this node read its new height.
	local tile = row*(HNX-1)+column+1
	local valid = G.support.top
	valid[tile],valid[tile-1],valid[tile-HNX],valid[tile-HNX+1] = nil,nil,nil,nil
end

local function setDepth(G, index, level)
	local before = G.wear[index] or 0
	if level <= before then return end
	-- Within this owner the sum changes exactly when its permanent surface changes.
	G.wearRevision = (G.wearRevision or 0) + level - before
	G.wear[index] = level
	if G.sandLayer then
		sandHeight(G, index)
		sandHeight(G, index-1)
		sandHeight(G, index+1)
		sandHeight(G, index-HNX)
		sandHeight(G, index+HNX)
	else
		G.H[index] = G.base.H[index] - level * WEAR_STEP
		G.bottom = min(G.bottom, G.H[index])
	end
	if index > G.wearLast then G.wearLast = index end
end

function ground.validWear(text)
	if text == nil then return true end
	if type(text) ~= "string" or #text == 0 or #text > WEAR_COUNT then return false end
	if text:sub(1, 1) == "s" then
		if #text == 1 or (#text - 1) % 5 ~= 0 or text:find("[^0-9a-f]", 2) then return false end
		local last = 0
		for i = 2, #text, 5 do
			local k = tonumber(text:sub(i, i + 3), 16)
			local level = tonumber(text:sub(i + 4, i + 4), 16)
			if k <= last or k > WEAR_COUNT or level < 1 or level > MAX_LEVEL then return false end
			last = k
		end
		return #text < last
	end
	if text:find(INVALID_LEVEL) or text:sub(-1) == "0" then return false end
	local _, zeros = text:gsub("0", "")
	return #text <= 1 + 5 * (#text - zeros)
end

function ground.owned(base, text)
	local sand = base and base.scene == "beach" and base.surface == "sand" and tw.world.tune.sandCraters == 1
	if not (sand or (base and base.surface == "grass" and tw.world.tune.grassStiffness > 0)) then
		if text ~= nil then return nil, "wear is unavailable on this pitch" end
		return base
	end
	if not ground.validWear(text) then return nil, "invalid ground wear" end
	base = base.base or base
	local G = {}
	for k, v in pairs(base) do G[k] = v end
	G.base, G.wear, G.wearLast = base, {}, 0
	-- Most throws change very few samples. Share every untouched original height.
	G.H = setmetatable({}, { __index = base.H })
	G.flat = false
	if sand then
		G.sandLayer = true
		G.top = G.top + WEAR_STEP*MAX_LEVEL
		G.bottom = G.bottom - WEAR_STEP*MAX_LEVEL
		ground.prepareBoxSupport(G)
	end
	G.views = { A = { G = G, flip = false, top = G.top }, B = { G = G, flip = true, top = G.top } }
	if text and text:sub(1, 1) == "s" then
		for i = 2, #text, 5 do
			local k = tonumber(text:sub(i, i + 3), 16)
			if sand and not canExcavate(k) then return nil, "sand crater outside the movable layer" end
			setDepth(G, k, tonumber(text:sub(i + 4, i + 4), 16))
		end
	elseif text then
		for i = 1, #text do
			local level = tonumber(text:sub(i, i), 16)
			if sand and level > 0 and not canExcavate(i) then return nil, "sand crater outside the movable layer" end
			setDepth(G, i, level)
		end
	end
	return G
end

function ground.pack(G)
	if not G or not G.wear or G.wearLast == 0 then return nil end
	local keys = {}
	for k in pairs(G.wear) do keys[#keys + 1] = k end
	local out = {}
	if 1 + 5 * #keys < G.wearLast then
		table.sort(keys)
		out[1] = "s"
		for i, k in ipairs(keys) do out[i + 1] = string.format("%04x%x", k, G.wear[k]) end
	else
		for k = 1, G.wearLast do
			local digit = 1 + (G.wear[k] or 0)
			out[k] = HEX:sub(digit, digit)
		end
	end
	return table.concat(out)
end

function ground.merge(dst, trial)
	if not dst or not dst.wear or not trial or not trial.wear then return end
	assert(dst.base == trial.base, "ground wear belongs to a different pitch")
	for k, level in pairs(trial.wear) do setDepth(dst, k, level) end
end

function ground.fork(G)
	if not G then return G end
	local copy = ground.owned(G.base or G)
	if G.wear then ground.merge(copy, G) end
	return copy
end

local function excavate(G, index, volume, remainder)
	if not canExcavate(index) then return end
	local old = G.wear[index] or 0
	if old >= MAX_LEVEL then return end
	local amount = (remainder[index] or 0) + volume/(WEAR_STEP*H_STEP*H_STEP)
	local whole = floor(amount)
	remainder[index] = amount-whole
	if whole > 0 then setDepth(G,index,min(MAX_LEVEL,old+whole)) end
end

function ground.displaceSand(V, x, y, volume, remainder)
	if V.flip then x,y = -x,8-y end
	local k,u,v = cell(x,y,H_STEP,HNX,HNY)
	excavate(V.G,k,volume*(1-u)*(1-v),remainder)
	excavate(V.G,k+1,volume*u*(1-v),remainder)
	excavate(V.G,k+HNX,volume*(1-u)*v,remainder)
	excavate(V.G,k+HNX+1,volume*u*v,remainder)
end

function ground.residual(V, x, y)
	if V.flip then x, y = -x, 8 - y end
	local k, u, v = cell(x, y, H_STEP, HNX, HNY)
	local w = V.G.wear
	return WEAR_STEP * ((1 - v) * ((1 - u) * (w[k] or 0) + u * (w[k + 1] or 0))
		+ v * ((1 - u) * (w[k + HNX] or 0) + u * (w[k + HNX + 1] or 0)))
end

-- Project the retained portion of the peak vertical depth onto the four nearby
-- original height samples. A point between samples leaves a broader, shallower
-- depression. Maximum absolute depth prevents repeatedly adding the same press.
function ground.press(V, x, y, depth)
	if V.flip then x, y = -x, 8 - y end
	if x < X0 or x > X1 or y < Y0 or y > Y1 then return end
	local k, u, v = cell(x, y, H_STEP, HNX, HNY)
	local peak = min(GRASS_LAYER, depth) * RETAINED / WEAR_STEP
	local G = V.G
	setDepth(G, k, floor(peak * (1 - u) * (1 - v) + 0.5))
	setDepth(G, k + 1, floor(peak * u * (1 - v) + 0.5))
	setDepth(G, k + HNX, floor(peak * (1 - u) * v + 0.5))
	setDepth(G, k + HNX + 1, floor(peak * u * v + 0.5))
end

local function round(v) return floor(v + 0.5) end

-- Nested height grids contain the full surface, in the same frame and units as the coarse grid.
local function describeRect(V, x0, y0, step, nx, ny)
	local h, sx, sy = {}, {}, {}
	for jy = 0, ny - 1 do
		for jx = 0, nx - 1 do
			local hh, gx, gy = ground.at(V, x0 + jx * step, y0 + jy * step)
			local k = jy * nx + jx + 1
			h[k], sx[k], sy[k] = round(hh * 1000), round(gx * 1000), round(gy * 1000)
		end
	end
	return { x0 = x0, y0 = y0, step = step, nx = nx, ny = ny, h = h, slopeX = sx, slopeY = sy }
end

local function describeFootprints(G, sample)
	local details = {}
	for i, p in ipairs(G.footprints) do
		details[i] = sample("print:" .. i, p.x0, p.y0, PRINT_STEP, p.nx, p.ny)
	end
	return details
end

-- A worn node supports the four bilinear cells beside it. Join each row of
-- affected cells into runs, then stack runs of equal width into rectangles.
-- Untouched gaps between distant throws never require fine samples.
local function describeWear(G, sample)
	local stride, touched = HNX - 1, {}
	local rim = G.sandLayer and 1 or 0
	for index in pairs(G.wear) do
		local x, y = (index - 1) % HNX, (index - 1) // HNX
		for j = max(0, y - 1 - rim), min(HNY - 2, y + rim) do
			for i = max(0, x - 1 - rim), min(stride - 1, x + rim) do touched[j * stride + i] = true end
		end
	end
	local cells = {}
	for k in pairs(touched) do cells[#cells + 1] = k end
	table.sort(cells)
	local rects, above, n = {}, {}, 1
	while n <= #cells do
		local first, last = cells[n], cells[n]
		local y = first // stride
		while cells[n + 1] == last + 1 and last % stride < stride - 1 do
			n, last = n + 1, last + 1
		end
		local x0, x1 = first % stride, last % stride + 1
		local r = above[x0]
		if r and r.x1 == x1 and r.y1 == y then
			r.y1 = y + 1
		else
			r = { x0 = x0, x1 = x1, y0 = y, y1 = y + 1 }
			rects[#rects + 1] = r
			above[x0] = r
		end
		n = n + 1
	end
	local details = {}
	for i, r in ipairs(rects) do
		local key = r.x0 .. ":" .. r.x1 .. ":" .. r.y0 .. ":" .. r.y1
		details[i] = sample(key, X0 + r.x0 * H_STEP, Y0 + r.y0 * H_STEP, H_STEP,
			r.x1 - r.x0 + 1, r.y1 - r.y0 + 1)
	end
	return details
end

-- What a client draws (docs/CLIENTS.md "The pitch"): the field sampled every `step` m
-- (0.25 unless given) over the grid's bounds, in pitch coordinates (side A's frame), rows
-- along y from y0, each row x0 .. x1: heights in mm, the slope's two parts in mm a metre,
-- hardness and thickness in hundredths (-100 .. 100). Integers, so it is small as JSON
-- and the same on every client.
local function describeGrid(V, coarse, step)
	local nx = floor((X1 - X0) / step + 0.5) + 1
	local ny = floor((Y1 - Y0) / step + 0.5) + 1
	local h, sx, sy, hard, thick = {}, {}, {}, {}, {}
	local i = 0
	for jy = 0, ny - 1 do
		local y = Y0 + jy * step
		for jx = 0, nx - 1 do
			local x = X0 + jx * step
			local hh, gx, gy = ground.at(coarse, x, y)
			local hd, th = ground.stuff(V, x, y)
			i = i + 1
			h[i], sx[i], sy[i] = round(hh * 1000), round(gx * 1000), round(gy * 1000)
			hard[i], thick[i] = round(hd * 100), round(th * 100)
		end
	end
	return { nx = nx, ny = ny, h = h, slopeX = sx, slopeY = sy, hard = hard, thick = thick }
end

local function describe(G, step, previous, cache)
	local V = ground.view(G, "A")
	local fineWear = G.wearRevision and step > H_STEP
	-- A changed coarse vertex would spread a narrow depression across its
	-- entire coarse cell. The nested grid alone supplies that displacement.
	local coarse = fineWear and G.base.views.A or V
	local grid = previous and previous.grid or describeGrid(V, coarse, step)
	local changed = {}
	if cache then
		cache.owner, cache.grid, cache.wear, cache.rects = G, grid, {}, {}
		for index, level in pairs(G.wear or {}) do
			cache.wear[index] = level
			if previous and previous.wear[index] ~= level then
				local x = X0 + (index - 1) % HNX * H_STEP
				local y = Y0 + ((index - 1) // HNX) * H_STEP
				changed[#changed + 1] = { x, y }
			end
		end
	end

	local function sample(key, x, y, spacing, nx, ny)
		local old = previous and previous.rects[key]
		if old then
			-- A changed node can alter its four neighbours (the sand rim).
			-- Height and slope then read nearby nodes, including at a knot.
			local pad = H_STEP * 2 + 1e-9
			local x1, y1 = x + (nx - 1) * spacing, y + (ny - 1) * spacing
			for _, point in ipairs(changed) do
				if point[1] >= x - pad and point[1] <= x1 + pad
					and point[2] >= y - pad and point[2] <= y1 + pad then
					old = nil
					break
				end
			end
		end
		local rect = old or describeRect(V, x, y, spacing, nx, ny)
		if cache then cache.rects[key] = rect end
		return rect
	end
	local detail
	if G.footprints then detail = describeFootprints(G, sample) end
	if fineWear then
		local wear = describeWear(G, sample)
		if detail then
			-- A fine footprint wins where the client sees overlapping patches.
			for _, rect in ipairs(wear) do detail[#detail + 1] = rect end
		else
			detail = wear
		end
	end
	return {
		seed = G.seed, scene = G.scene, surface = G.surface, flat = G.flat, obstacles = G.obstacles,
		detail = detail,
		x0 = X0, y0 = Y0, step = step, nx = grid.nx, ny = grid.ny,
		-- The local detail can lie between coarse vertices. Round its bounds
		-- outwards so that they enclose every point of the continuous field.
		top = detail and ceil(G.top * 1000) or round(G.top * 1000),
		bottom = detail and floor(G.bottom * 1000) or round(G.bottom * 1000),
		h = grid.h, slopeX = grid.slopeX, slopeY = grid.slopeY, hard = grid.hard, thick = grid.thick,
	}
end

function ground.describe(G, step)
	return describe(G, step or 0.25)
end

-- At the default spacing the coarse grid always describes the immutable pitch.
-- Reuse detail rectangles only for consecutive reads of that same ground owner.
function ground.describeCached(G, previous)
	local cache = {}
	cache.pitch = describe(G, 0.25, previous and previous.owner == G and previous or nil, cache)
	return cache
end

tw.ground = ground
