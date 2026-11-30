-- Additional box contacts between the existing vertex slots. Work in permanent pitch
-- coordinates: a bilinear cell minus a box plane cannot peak in its interior.
-- The remaining possible supports are local maxima along wood edges and terrain
-- knots inside downward faces. All scratch is shared, as in core/collide.
import "core/tw"
import "core/ground"
local ground = tw.ground
local support = {}
local abs, min, max, floor, ceil, sqrt = math.abs, math.min, math.max, math.floor, math.ceil, math.sqrt
local coarse = ground.H_STEP
local fine = ground.PRINT_STEP
local divisions = floor(coarse / fine + 0.5)
local bounds = ground.BOUNDS
local x0, y0 = bounds.x0, bounds.y0
local cols = floor((bounds.x1 - x0) / coarse + 0.5)
local rows = floor((bounds.y1 - y0) / coarse + 0.5)
local roundoff = 1e-12

-- Cache local component slope bounds and a height ceiling on the immutable patch.
-- The partial derivatives of a bilinear cell take their extrema at its corners.
local function cacheTile(G, i, j, k)
	local cache = G.support
	local base = j * (cols + 1) + i + 1
	local subdivision = G.footprintCells and G.footprintCells[base] and divisions or 1
	local step = coarse / subdivision
	local x, y = x0 + i * coarse, y0 + j * coarse
	local hi, lx, hx, ly, hy = -math.huge, math.huge, -math.huge, math.huge, -math.huge
	for a = 0, subdivision - 1 do
		for b = 0, subdivision - 1 do
			local xx, yy = x + a * step, y + b * step
			local h00 = ground.at(G.views.A, xx, yy)
			local h10 = ground.at(G.views.A, xx + step, yy)
			local h01 = ground.at(G.views.A, xx, yy + step)
			local h11 = ground.at(G.views.A, xx + step, yy + step)
			hi = max(hi, h00, h10, h01, h11)
			local dx, dx1 = (h10 - h00) / step,(h11 - h01) / step
			local dy, dy1 = (h01 - h00) / step,(h11 - h10) / step
			if subdivision == divisions then
				local idx = (divisions * j + b) * (divisions * cols) + divisions * i + a + 1
				cache.h[idx], cache.dx[idx], cache.dy[idx], cache.cross[idx] = h00, dx, dy,(dx1 - dx) / step
			end
			lx, hx, ly, hy = min(lx, dx, dx1), max(hx, dx, dx1), min(ly, dy, dy1), max(hy, dy, dy1)
		end
	end
	cache.top[k], cache.xmin[k], cache.xmax[k], cache.ymin[k], cache.ymax[k] = hi, lx, hx, ly, hy
end

-- The physical bilinear patch at an interior sample, in permanent pitch coordinates.
-- With its mixed derivative the tangent limits on an entire line segment follow
-- from one lookup. Fine coefficients use the same absolute heights as ground.at.
local function cellPolynomial(G, x, y)
	local xx, yy = max(bounds.x0, min(bounds.x1, x)), max(bounds.y0, min(bounds.y1, y))
	local i = min(cols - 1, floor((xx - x0) / coarse))
	local j = min(rows - 1, floor((yy - y0) / coarse))
	local k = j * (cols + 1) + i + 1
	local h, dx, dy, cross, u, v
	if G.footprintCells and G.footprintCells[k] then
		local cache = G.support
		i = min(divisions * cols - 1, max(divisions * i, min(divisions * (i + 1) - 1, floor((xx - x0) / fine))))
		j = min(divisions * rows - 1, max(divisions * j, min(divisions * (j + 1) - 1, floor((yy - y0) / fine))))
		local idx = j * divisions * cols + i + 1
		local tx, ty = i // divisions, j // divisions
		local tile = ty*cols + tx + 1
		if not cache.top[tile] then cacheTile(G, tx, ty, tile) end
		h, dx, dy, cross = cache.h[idx], cache.dx[idx], cache.dy[idx], cache.cross[idx]
		u, v = xx - (x0 + i * fine), yy - (y0 + j * fine)
	else
		local H = G.H
		h = H[k]
		dx, dy = (H[k + 1] - h) / coarse,(H[k + cols + 1] - h) / coarse
		cross = ((H[k + cols + 2] - H[k + cols + 1]) / coarse - dx) / coarse
		u, v = xx - (x0 + i * coarse), yy - (y0 + j * coarse)
	end
	h = h + dx * u + dy * v + cross * u * v
	dx, dy = dx + cross * v, dy + cross * u
	if x ~= xx then dx, cross = 0, 0 end
	if y ~= yy then dy, cross = 0, 0 end
	return h, dx, dy, cross
end

local X, Y, Z, NX, NY, NZ = {}, {}, {}, {}, {}, {}
local lowX, highX, lowY, highY, ceiling, step, reach
local view, box, flip, margin, append, vertexCount
local function boundsForBox(G, xl, xh, yl, yh)
	local cache = G.support
	lowX, highX, lowY, highY, ceiling, step = math.huge, -math.huge, math.huge, -math.huge, -math.huge, coarse
	local i0 = min(cols - 1, max(0, floor((xl - x0) / coarse)))
	local i1 = min(cols - 1, max(0, floor((xh - x0) / coarse)))
	local j0 = min(rows - 1, max(0, floor((yl - y0) / coarse)))
	local j1 = min(rows - 1, max(0, floor((yh - y0) / coarse)))
	for j = j0, j1 do
		for i = i0, i1 do
			local k = j * cols + i + 1
			if not cache.top[k] then cacheTile(G, i, j, k) end
			ceiling = max(ceiling, cache.top[k])
			lowX, highX = min(lowX, cache.xmin[k]), max(highX, cache.xmax[k])
			lowY, highY = min(lowY, cache.ymin[k]), max(highY, cache.ymax[k])
			if G.footprintCells and G.footprintCells[j * (cols + 1) + i + 1] then step = fine end
		end
	end
	if xl < bounds.x0 or xh > bounds.x1 then lowX, highX = min(lowX, 0), max(highX, 0) end
	if yl < bounds.y0 or yh > bounds.y1 then lowY, highY = min(lowY, 0), max(highY, 0) end
	local gx, gy = max(abs(lowX), abs(highX)), max(abs(lowY), abs(highY))
	reach = ceiling + margin * sqrt(1 + gx * gx + gy * gy) + roundoff
end

-- Is this terrain normal also a supporting plane through the wood edge?
local function supportsWood(x, y, z, gx, gy)
	local b = box
	if flip then x, y, gx, gy = -x, 8 - y, -gx, -gy end
	local tx = b.r31 - gx * b.r11 - gy * b.r21
	local ty = b.r32 - gx * b.r12 - gy * b.r22
	local tz = b.r33 - gx * b.r13 - gy * b.r23
	local extent = abs(tx) * b.hx + abs(ty) * b.hy + abs(tz) * b.hz - b.bevel * min(abs(tx), abs(ty))
	return z - b.z - gx * (x - b.x) - gy * (y - b.y) + extent <= roundoff
end

-- At a grid knot there may be a whole interval of terrain normals even after
-- requiring zero slope difference along the wood edge (e.g. the very end of a
-- ridge). Pick the closest admissible slope which supports the whole prism.
local function restrict(lo, hi, coefficient, rhs)
	if coefficient > 0 then hi = min(hi, rhs / coefficient)
	elseif coefficient < 0 then lo = max(lo, rhs / coefficient)
	elseif rhs < -roundoff then return 1, 0 end
	return lo, hi
end
local function knotNormal(x, y, z, gx, gy, kind, dx, dy, h)
	local tex, tey = -dy, dx
	local lo, hi = -math.huge, math.huge
	local half = step / 2
	local xl, xh, yl, yh = gx, gx, gy, gy
	if kind % 2 == 1 then
		local a = (h - cellPolynomial(view.G, x - half, y)) / half
		local b = (cellPolynomial(view.G, x + half, y) - h) / half
		xl, xh = min(a, b), max(a, b)
	end
	if kind >= 2 then
		local a = (h - cellPolynomial(view.G, x, y - half)) / half
		local b = (cellPolynomial(view.G, x, y + half) - h) / half
		yl, yh = min(a, b), max(a, b)
	end
	lo, hi = restrict(lo, hi, tex, xh - gx + roundoff)
	lo, hi = restrict(lo, hi, -tex, gx - xl + roundoff)
	lo, hi = restrict(lo, hi, tey, yh - gy + roundoff)
	lo, hi = restrict(lo, hi, -tey, gy - yl + roundoff)
	for i = 1, vertexCount do
		local xx, yy = X[i] - x, Y[i] - y
		lo, hi = restrict(lo, hi, tex * xx + tey * yy, Z[i] - z - gx * xx - gy * yy + roundoff)
	end
	if lo <= hi then
		local blend = max(lo, min(hi, 0))
		return gx + blend * tex, gy + blend * tey
	end
end

-- Feature identity combines the wood edge or face with the physical terrain feature.
local function emit(x, y, z, gx, gy, wood, kind, dx, dy)
	local h = ground.at(view, x, y)
	-- This sampled wood edge still cannot pass through the terrain when
	-- another point is lower on the prism. Keep its unilateral constraint
	-- across changes of supporting face; a positive gap supplies the usual
	-- speculative velocity bound. Prefer the common normal when the terrain
	-- crease admits one and otherwise keep the terrain's edge-extremum normal.
	if wood <= 24 and kind ~= 0 and not supportsWood(x, y, z, gx, gy) then
		local commonX, commonY = knotNormal(x, y, z, gx, gy, kind, dx, dy, h)
		if commonX then
			gx, gy = commonX, commonY
		elseif kind == 3 then
			-- At both grid axes the edge can leave the knot through either
			-- adjoining cell. A diagonal gradient blend alone is not the
			-- differential for both motions. Leave this row to a common
			-- supporting plane or to the adjacent physical features.
			return
		end
	end
	local inv = 1 / sqrt(1 + gx * gx + gy * gy)
	local sep = (z - h) * inv
	if sep >= margin then return end
	local ix = min(cols * divisions, max(0, floor((x - x0) / fine + roundoff)))
	local iy = min(rows * divisions, max(0, floor((y - y0) / fine + roundoff)))
	-- Along a physical grid line its varying coordinate names the physical
	-- segment; a smooth witness belongs to its bilinear cell.
	local k = min(rows - 1, iy // divisions) * (cols + 1) + min(cols - 1, ix // divisions) + 1
	if not (view.G.footprintCells and view.G.footprintCells[k]) then ix, iy = ix - ix % divisions, iy - iy % divisions end
	local key = 17 + ((iy * (cols * divisions + 1) + ix) * 4 + kind) * 64 + wood
	if flip then x, y, gx, gy = -x, 8 - y, -gx, -gy end
	append(box, false, x, y, z, -gx * inv, -gy * inv, inv, sep, key)
end

local cuts = {}
local function split(n, s, d, o, extent)
	if d == 0 then return n end
	local lo, hi = min(s, s + d), max(s, s + d)
	for i = max(0, ceil((lo - o) / step)), min(extent, floor((hi - o) / step)) do
		local t = (o + i * step - s) / d
		if t > 0 and t < 1 then n = n + 1; cuts[n] = t end
	end
	return n
end

local function edge(v, w, wood)
	local x, y, z = X[v], Y[v], Z[v]
	local dx, dy, dz = X[w] - x, Y[w] - y, Z[w] - z
	if min(z, Z[w]) > reach then return end
	local ax, bx = dx * lowX, dx * highX
	local ay, by = dy * lowY, dy * highY
	if dz < min(ax, bx) + min(ay, by) - roundoff or dz > max(ax, bx) + max(ay, by) + roundoff then return end
	cuts[1], cuts[2] = 0, 1
	local n = split(split(2, x, dx, x0, cols * coarse / step), y, dy, y0, rows * coarse / step)
	for i = #cuts, n + 1, -1 do cuts[i] = nil end
	table.sort(cuts)
	local t0, prev, prevX, prevY = 0, nil, nil, nil
	for i = 2, n do
		local t1 = cuts[i]
		if t1 - t0 > roundoff then
			-- Inside one physical cell the gradient changes linearly along the edge.
			local dt = t1 - t0
			local t = (t0 + t1) / 2
			local _, gx, gy, cross = cellPolynomial(view.G, x + t * dx, y + t * dy)
			local sx, sy = cross * dy * dt / 2, cross * dx * dt / 2
			local gx0, gy0, gx1, gy1 = gx - sx, gy - sy, gx + sx, gy + sy
			local d0, d1 = gx0 * dx + gy0 * dy - dz, gx1 * dx + gy1 * dy - dz
			if prev and prev >= -roundoff and d0 <= roundoff and prev - d0 > roundoff then
				local tBlend = min(1, max(0, prev / (prev - d0)))
				local px, py = x + t0 * dx, y + t0 * dy
				local onX = abs((px - x0) / step - floor((px - x0) / step + 0.5)) < 1e-10
				local onY = abs((py - y0) / step - floor((py - y0) / step + 0.5)) < 1e-10
				emit(px, py, z + t0 * dz, prevX + tBlend * (gx0 - prevX), prevY + tBlend * (gy0 - prevY),
					wood,(onX and 1 or 0) + (onY and 2 or 0), dx, dy)
			end
			if d0 > roundoff and d1 < -roundoff then
				local f = d0 / (d0 - d1)
				t = t0 + f * dt
				emit(x + t * dx, y + t * dy, z + t * dz, gx0 + f * (gx1 - gx0), gy0 + f * (gy1 - gy0), wood, 0)
			end
			t0, prev, prevX, prevY = t1, d1, gx1, gy1
		end
	end
end

local ids = {}
local function face(n, nx, ny, nz, wood)
	if nz >= 0 then return end
	local gx, gy = -nx / nz, -ny / nz
	if gx < lowX - roundoff or gx > highX + roundoff or gy < lowY - roundoff or gy > highY + roundoff then return end
	local v = ids[1]
	local xl, xh, yl, yh, low = X[v], X[v], Y[v], Y[v], Z[v]
	for i = 2, n do
		local k = ids[i]
		xl, xh, yl, yh, low = min(xl, X[k]), max(xh, X[k]), min(yl, Y[k]), max(yh, Y[k]), min(low, Z[k])
	end
	if low > reach then return end
	for ix = max(0, ceil((xl - x0) / step)), min(cols * coarse / step, floor((xh - x0) / step)) do
		for iy = max(0, ceil((yl - y0) / step)), min(rows * coarse / step, floor((yh - y0) / step)) do
			local x, y = x0 + ix * step, y0 + iy * step
			local inside = true
			-- The outward-oriented downward face projects clockwise. Its
			-- boundary belongs to the edge routine, not to both manifolds.
			for i = 1, n do
				local a, b = ids[i], ids[i % n + 1]
				if (X[b] - X[a]) * (y - Y[a]) - (Y[b] - Y[a]) * (x - X[a]) >= -roundoff * 1e-2 then inside = false; break end
			end
			if inside then
				local z = Z[v] + gx * (x - X[v]) + gy * (y - Y[v])
				local h = cellPolynomial(view.G, x, y)
				local left = cellPolynomial(view.G, x - step, y) + gx * step - h
				local right = cellPolynomial(view.G, x + step, y) - gx * step - h
				local down = cellPolynomial(view.G, x, y - step) + gy * step - h
				local up = cellPolynomial(view.G, x, y + step) - gy * step - h
				if max(left, right, down, up) <= roundoff and min(left, right) < -roundoff and min(down, up) < -roundoff then
					emit(x, y, z, gx, gy, wood, 3)
				end
			end
		end
	end
end

-- A reduced contact manifold can leave out part of a broad loaded face.
-- Four actual terrain points inside the wood enclose the centre projection.
-- This certificate only establishes support; a failed sample is inconclusive.
local function insideAtGround(b, V, dx, dy, lift)
	local dz = ground.at(V, b.x+dx, b.y+dy) - b.z + lift
	local x = abs(dx*b.r11 + dy*b.r21 + dz*b.r31)
	local y = abs(dx*b.r12 + dy*b.r22 + dz*b.r32)
	local z = abs(dx*b.r13 + dy*b.r23 + dz*b.r33)
	return x <= b.hx and y <= b.hy and z <= b.hz and x+y <= b.hx+b.hy-(b.bevel or 0)
end

function support.straddles(b, V, lift)
	lift = lift or 0
	local r = min(b.hx, b.hy, b.hz)/2
	return insideAtGround(b, V, -r, 0, lift) and insideAtGround(b, V, r, 0, lift)
		and insideAtGround(b, V, 0, -r, lift) and insideAtGround(b, V, 0, r, lift)
end


-- A narrow diagonal patch may surround the centre without reaching the four
-- cardinal probes. On each ray use actual ground points within the wood.
-- The centre lies strictly inside their hull when no empty half-plane fits.
local rayX, rayY = {}, {}
for i = 0, 63 do
	local angle = i*math.pi/32
	rayX[i], rayY[i] = math.cos(angle), math.sin(angle)
end

local radialSamples = { 1, 0.875, 0.75, 0.5, 0.25 }

local fineSamples = { 1, 0.9375, 0.875, 0.8125, 0.75, 0.625, 0.5, 0.375, 0.25, 0.125, 0.0625 }

local samplesByRay, sortedPoints, polygon = {}, {}, {}
for i = 0, 63 do samplesByRay[i] = {} end
local function precedes(a,b) return a.x < b.x or (a.x == b.x and a.y < b.y) end
local function turn(a,b,c) return (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x) end

function support.encloses(b, V, lift, fine)
	local stride, samples = fine and 1 or 4, fine and fineSamples or radialSamples
	local n = 0
	for i = 0, 63, stride do
		local ux, uy = rayX[i], rayY[i]
		-- Project the complete wood; a lying kubb can bear on its far end.
		local reach = b.hx*abs(ux*b.r11+uy*b.r21) + b.hy*abs(ux*b.r12+uy*b.r22)
			+ b.hz*abs(ux*b.r13+uy*b.r23)
		for _, f in ipairs(samples) do
			local dx, dy = ux*reach*f, uy*reach*f
			if insideAtGround(b,V,dx,dy,lift) then
				local point = samplesByRay[i]
				point.x, point.y = dx, dy
				n = n+1
				sortedPoints[n] = point
				break
			end
		end
	end
	if n < 3 then return false end
	for i = #sortedPoints,n+1,-1 do sortedPoints[i] = nil end
	table.sort(sortedPoints,precedes)
	local m = 0
	for i = 1,n do
		while m >= 2 and turn(polygon[m-1],polygon[m],sortedPoints[i]) <= 0 do m=m-1 end
		m=m+1; polygon[m]=sortedPoints[i]
	end
	local lower = m
	for i = n-1,1,-1 do
		while m > lower and turn(polygon[m-1],polygon[m],sortedPoints[i]) <= 0 do m=m-1 end
		m=m+1; polygon[m]=sortedPoints[i]
	end
	-- The solver cannot locate an edge more accurately than its slop.
	-- A centre balanced at that edge is inconclusive, even with contact
	-- points on both sides of its mathematical projection.
	if m < 4 then return false end
	for i = 1,m-1 do
		local a, c = polygon[i],polygon[i+1]
		local dx,dy=c.x-a.x,c.y-a.y
		local moment=dy*a.x-dx*a.y
		if moment<=0 or moment*moment<=lift*lift*(dx*dx+dy*dy) then return false end
	end
	return true
end

local lx, ly = {}, {}
function support.contacts(b, margin_, V, add)
	if tw.body.lowestZ(b) > V.top + margin_ * V.G.support.stretch then return end
	box, view, flip, margin, append = b, V.G.views.A, V.flip, margin_, add
	local hx, hy, hz, c = b.hx, b.hy, b.hz, b.bevel
	local n = c > 0 and 8 or 4
	vertexCount = 2 * n
	if n == 8 then
		lx[1], ly[1], lx[2], ly[2], lx[3], ly[3], lx[4], ly[4] = hx, hy - c, hx - c, hy, -hx + c, hy, -hx, hy - c
		lx[5], ly[5], lx[6], ly[6], lx[7], ly[7], lx[8], ly[8] = -hx, -hy + c, -hx + c, -hy, hx - c, -hy, hx, -hy + c
	else
		lx[1], ly[1], lx[2], ly[2], lx[3], ly[3], lx[4], ly[4] = hx, hy, -hx, hy, -hx, -hy, hx, -hy
	end
	local s = flip and -1 or 1
	local ax, ay = s * b.x, flip and 8 - b.y or b.y
	local ex = abs(b.r11) * hx + abs(b.r12) * hy + abs(b.r13) * hz
	local ey = abs(b.r21) * hx + abs(b.r22) * hy + abs(b.r23) * hz
	boundsForBox(V.G, ax - ex, ax + ex, ay - ey, ay + ey)
	if tw.body.lowestZ(b) > reach then return end
	for i = 1, n do
		local x, y = lx[i], ly[i]
		local px, py, pz = ax + s * (b.r11 * x + b.r12 * y), ay + s * (b.r21 * x + b.r22 * y), b.z + b.r31 * x + b.r32 * y
		X[i], Y[i], Z[i] = px - s * b.r13 * hz, py - s * b.r23 * hz, pz - b.r33 * hz
		X[i + n], Y[i + n], Z[i + n] = px + s * b.r13 * hz, py + s * b.r23 * hz, pz + b.r33 * hz
		local j = i % n + 1
		local dx, dy = lx[j] - x, ly[j] - y
		NX[i], NY[i], NZ[i] = s * (b.r11 * dy - b.r12 * dx), s * (b.r21 * dy - b.r22 * dx), b.r31 * dy - b.r32 * dx
	end
	for i = 1, n do
		local j = i % n + 1
		if b.r33 > 0 or NZ[i] < 0 then edge(i, j, i) end
		if b.r33 < 0 or NZ[i] < 0 then edge(i + n, j + n, 8 + i) end
		if NZ[i] < 0 or NZ[(i + n - 2) % n + 1] < 0 then edge(i, i + n, 16 + i) end
		if NZ[i] < 0 then
			ids[1], ids[2], ids[3], ids[4] = i, j, j + n, i + n
			face(4, NX[i], NY[i], NZ[i], 26 + i)
		end
	end
	if b.r33 ~= 0 then
		local sign = b.r33 > 0 and -1 or 1
		for i = 1, n do ids[i] = sign < 0 and n - i + 1 or n + i end
		face(n, sign * s * b.r13, sign * s * b.r23, sign * b.r33, sign < 0 and 25 or 26)
	end
end
-- A contact on a wood edge against a particular terrain cell may migrate inside
-- that cell. A contact on a different cell starts cold. Recycle slots only once
-- neither this nor the previous solver run can still refer to them.
function support.slot(b, key, prev, stamp)
	local slots = b.terrainKeys
	local free
	for j = 1, #slots do
		local k = 16 + j
		if slots[j] == key then b.terrainUse[j] = stamp; return k end
		local used = b.terrainUse[j]
		if not free and used ~= prev and used ~= stamp then free = j end
	end
	local j = free or #slots + 1
	slots[j], b.terrainUse[j] = key, stamp
	b.gStamp[16 + j] = nil
	return 16 + j
end

tw.terrainSupport = support
