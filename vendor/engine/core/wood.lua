-- The pieces as 3D models: each kubb, the king and each baton one block of wood in the
-- shape the engine plays (core/body.lua, the faithful pieces of tune/faithful.lua), with
-- its paint laid on that one surface as flat areas of colour, never a second solid over
-- it (Jamie, 2026-12-04: "the king is one piece of wood and it might be painted"; "we
-- should assume there are other real 3D users in the future so the models themselves
-- should be in the engine"). A client that draws in 3D builds its mesh from wood.block
-- or wood.baton and fills its pictures from wood.paint; one that draws flat reads the
-- same sets (wood.sets). Pure Lua, no playdate.*; nothing in the physics reads it.
--
--   wood.EASE                        m: how much the two ends' edges are eased (drawn only:
--                                    the engine's box keeps square ends)
--   wood.block(w, h, bevel)          a kubb standing on its foot, centred
--   wood.king(w, h, bevel)           the king: a block whose top is carved into its crown
--   wood.baton(length, r, rim, n, k) a baton along its axis, centred, its ends' rims rounded
--   wood.layout(w, bevel)            where each of a block's eight sides falls in u
--   wood.sets[id]                    a kubb set's paint, or nil for plain wood (classic)
--   wood.paint(kind, set, look, team, size)  a piece's paint in a scene look
--   wood.piece(kind, set, look, team)        mesh, paint and size, from the pieces in force
--
-- A mesh, in the engine's local frame (z the long axis, as core/body has it):
--   { positions = { x, y, z, x, y, z, ... }, normals = { ... }, uvs = { u, v, ... },
--     indices = { i, j, k, ... } (0-based, three per triangle, counter-clockwise seen from
--     outside), parts = { p, ... } (one per triangle: 0 the sides, 1 the top end, 2 the
--     foot) }. One vertex per corner of each flat face, so faces stay crisp; the baton's
--   side is smooth. On a block's sides u runs once round it (wood.layout) and v from the
--   foot (0) to the top (1); on each end u and v are x and y across it (0 to 1). On a
--   baton u runs round it and v from one end (0) to the other (1).
--
-- A paint: { light = "lit" (shaded by the scene) or "unlit" (its colours as they are),
--   roughness, sides = { base, rects }, top = { base, rects }, foot = { base, rects } },
--   each rect { u0, u1, v0, v1, rgb } in that part's u and v, painted in order over the
--   base colour. Colours are 0xrrggbb integers. A baton's paint has `sides` only.
import "core/tw"
import "core/body"
import "core/pitch"
import "core/palette"

local sqrt, sin, cos, pi = math.sqrt, math.sin, math.cos, math.pi
local min, max, abs = math.min, math.max, math.abs

local wood = {}

wood.EASE = 0.0015

-- The cross-section of a box 2a across, its corners cut c each way, as { x, y } pairs,
-- counter-clockwise from the +x face's near end: point 2k to 2k+1 is a face, 2k+1 to
-- 2k+2 a chamfer.
local function octagon(a, c)
	return {
		{ a, -a + c }, { a, a - c }, { a - c, a }, { -a + c, a },
		{ -a, a - c }, { -a, -a + c }, { -a + c, -a }, { a - c, -a },
	}
end

local function normalize(x, y, z)
	local l = sqrt(x * x + y * y + z * z)
	return x / l, y / l, z / l
end

local function newMesh()
	return { positions = {}, normals = {}, uvs = {}, indices = {}, parts = {} }
end

-- A flat convex polygon (corners { x, y, z }, uv { u, v }, in order either way round),
-- wound to face (ox, oy, oz).
local function face(m, corners, uv, ox, oy, oz, part)
	local a, b, c = corners[1], corners[2], corners[3]
	local ux, uy, uz = b[1] - a[1], b[2] - a[2], b[3] - a[3]
	local vx, vy, vz = c[1] - a[1], c[2] - a[2], c[3] - a[3]
	local nx, ny, nz = uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx
	local n = #corners
	local order = {}
	if nx * ox + ny * oy + nz * oz < 0 then
		for i = n, 1, -1 do order[#order + 1] = i end
	else
		for i = 1, n do order[#order + 1] = i end
	end
	local fx, fy, fz = normalize(ox, oy, oz)
	local base = #m.positions // 3
	for _, i in ipairs(order) do
		local p, t = corners[i], uv[i]
		local P, N, U = m.positions, m.normals, m.uvs
		P[#P + 1], P[#P + 2], P[#P + 3] = p[1], p[2], p[3]
		N[#N + 1], N[#N + 2], N[#N + 3] = fx, fy, fz
		U[#U + 1], U[#U + 2] = t[1], t[2]
	end
	for i = 1, n - 2 do
		local I = m.indices
		I[#I + 1], I[#I + 2], I[#I + 3] = base, base + i, base + i + 1
		m.parts[#m.parts + 1] = part
	end
end

-- Where each of a block's eight sides falls in u, by its true width round the piece, so
-- paint keeps its size on the faces and on the chamfers: { edges = { u at the start of
-- side 0 .. 7, then 1 }, face = a face's width, chamfer = a chamfer's width (m),
-- total = the way round (m) }. Even sides are faces, odd sides chamfers.
function wood.layout(w, c, round)
	local f, ch = w - 2 * c, c * (round and pi/2 or sqrt(2))
	local total = 4 * (f + ch)
	local edges, u = { 0 }, 0
	for i = 0, 7 do
		u = u + ((i % 2 == 0) and f or ch) / total
		edges[#edges + 1] = (i == 7) and 1 or u
	end
	return { edges = edges, face = f, chamfer = ch, total = total }
end

-- The chamfer a mesh is cut with: the piece's own, at least half a millimetre (a square
-- piece is drawn with that hairline, so its sides stay eight), at most a quarter across.
local function cut(w, bevel) return max(min(bevel or 0, w / 4), 0.0005) end

function wood.block(w, h, bevel)
	local a, e = w / 2, min(wood.EASE, h / 4)
	local c = cut(w, bevel)
	local L = wood.layout(w, c)
	local outer = octagon(a, c)
	-- the end's face: every side moved in by e (the chamfer's line e further in too)
	local inner = octagon(a - e, max(c - e * (2 - sqrt(2)), 0.0002))
	local m = newMesh()
	local z0, z1 = -h / 2, h / 2
	local function p(q, z) return { q[1], q[2], z } end
	for i = 1, 8 do
		local j = i % 8 + 1
		local u0, u1 = L.edges[i], L.edges[i + 1]
		local ox, oy = normalize((outer[i][1] + outer[j][1]) / 2, (outer[i][2] + outer[j][2]) / 2, 0)
		face(m, { p(outer[i], z0 + e), p(outer[j], z0 + e), p(outer[j], z1 - e), p(outer[i], z1 - e) },
			{ { u0, e / h }, { u1, e / h }, { u1, 1 - e / h }, { u0, 1 - e / h } }, ox, oy, 0, 0)
		-- the eased edges at the top and the foot
		face(m, { p(outer[i], z1 - e), p(outer[j], z1 - e), p(inner[j], z1), p(inner[i], z1) },
			{ { u0, 1 - e / h }, { u1, 1 - e / h }, { u1, 1 }, { u0, 1 } }, ox, oy, 1, 0)
		face(m, { p(outer[i], z0 + e), p(outer[j], z0 + e), p(inner[j], z0), p(inner[i], z0) },
			{ { u0, e / h }, { u1, e / h }, { u1, 0 }, { u0, 0 } }, ox, oy, -1, 0)
	end
	local top, foot, uv = {}, {}, {}
	for i = 1, 8 do
		top[i] = p(inner[i], z1)
		foot[i] = p(inner[i], z0)
		uv[i] = { inner[i][1] / w + 0.5, inner[i][2] / w + 0.5 }
	end
	face(m, top, uv, 0, 0, 1, 1)
	face(m, foot, uv, 0, 0, -1, 2)
	return m
end

-- A solid turned cylinder `length` end to end and `r` round, each end a flat face whose
-- rim is rounded by `rim` (a real baton's eased end, not a capsule's dome, not a sharp
-- cut). n segments round it (32), k steps round each rim (4). One part: the sides.
function wood.baton(length, r, rim, n, k)
	n, k = n or 32, k or 4
	local rho = max(min(rim or 0, r * 0.9), 0.0005)
	-- the profile from the foot's rim to the top's: distance from the axis, z, and the
	-- normal's radial and z parts
	local profile = {}
	for s = 0, k do
		local t = s / k * pi / 2 -- 0: the end face, pi/2: the side
		profile[#profile + 1] = { r - rho + rho * sin(t), -length / 2 + rho - rho * cos(t), sin(t), -cos(t) }
	end
	for s = 0, k do
		local t = s / k * pi / 2 -- 0: the side, pi/2: the end face
		profile[#profile + 1] = { r - rho + rho * cos(t), length / 2 - rho + rho * sin(t), cos(t), sin(t) }
	end
	local m = newMesh()
	local P, N, U, I = m.positions, m.normals, m.uvs, m.indices
	local ring = n + 1 -- the seam's column twice, u 0 and 1
	for _, row in ipairs(profile) do
		for s = 0, n do
			local a = s / n * 2 * pi
			local cs, sn = cos(a), sin(a)
			P[#P + 1], P[#P + 2], P[#P + 3] = row[1] * cs, row[1] * sn, row[2]
			local x, y, z = normalize(row[3] * cs, row[3] * sn, row[4])
			N[#N + 1], N[#N + 2], N[#N + 3] = x, y, z
			U[#U + 1], U[#U + 2] = s / n, row[2] / length + 0.5
		end
	end
	for row = 0, #profile - 2 do
		for s = 0, n - 1 do
			local a = row * ring + s
			local b, c = a + 1, a + ring
			local d = c + 1
			-- outward: round the axis counter-clockwise, then up
			I[#I + 1], I[#I + 2], I[#I + 3] = a, b, c
			I[#I + 1], I[#I + 2], I[#I + 3] = b, d, c
			m.parts[#m.parts + 1] = 0
			m.parts[#m.parts + 1] = 0
		end
	end
	-- the two flat ends
	for _, e in ipairs { { -length / 2, -1, 0 }, { length / 2, 1, 1 } } do
		local corners, uv = {}, {}
		for s = 0, n - 1 do
			local a = s / n * 2 * pi
			corners[#corners + 1] = { (r - rho) * cos(a), (r - rho) * sin(a), e[1] }
			uv[#uv + 1] = { s / n, e[3] }
		end
		face(m, corners, uv, 0, 0, e[2], 0)
	end
	return m
end

-- The king's crown, carved (Jamie, 2026-12-04: "is it possible to get the crown of the
-- king 3D correct?"): two V grooves sawn across the top each way, `wood.crownCut` of its
-- height deep at the bottom of each groove, so its top is points at the corners, the
-- middle of each side and the centre, and each side's top edge rises and falls
-- point, notch, point, notch, point (the web's drawn king: world.js drawKing, kingCrown
-- 0.11). Drawn only: the engine plays the king as its flat-topped box, which the points
-- still reach.
wood.crownCut = tw.piece.kinds.king.crownCut -- a third shallower than 1.13.6's 0.11 (Jamie, 2026-12-05: "a bit too pointy")

-- How far the crown is cut down at (x, y) on a king `w` across: each groove is a V
-- whose bottom lies a quarter of the way in from a side, so across one side the cut is a
-- triangle wave, 0 at the corners and the middle; the deeper of the two ways wins.
local function crownDepth(x, y, w, d)
	local function v(q)
		local t = (q / w + 0.5) * 4   -- 0 .. 4 across
		local f = t - 2 * math.floor(t / 2) -- 0 .. 2 within each half
		return d * (1 - abs(f - 1))
	end
	return max(v(x), v(y))
end

-- A convex polygon (corners { x, y, z }) fanned round its centre, so corners in a line
-- make no sliver; normal (ox, oy, oz).
local function fan(m, corners, uv, ox, oy, oz, part)
	local n = #corners
	local cx, cy, cz, cu, cv = 0, 0, 0, 0, 0
	for i = 1, n do
		cx, cy, cz = cx + corners[i][1], cy + corners[i][2], cz + corners[i][3]
		cu, cv = cu + uv[i][1], cv + uv[i][2]
	end
	local c, cuv = { cx / n, cy / n, cz / n }, { cu / n, cv / n }
	for i = 1, n do
		local j = i % n + 1
		face(m, { c, corners[i], corners[j] }, { cuv, uv[i], uv[j] }, ox, oy, oz, part)
	end
end

-- Split a grid of crown facets along the groove intersections. Clip to
-- the actual perimeter, which depends on the profile used by the session.
local function crown(m,w,top,clip)
	local a = w / 2
	local xs = { -a, -w / 4, 0, w / 4, a }
	for ix = 1, 4 do
		for iy = 1, 4 do
			local x0, x1, y0, y1 = xs[ix], xs[ix + 1], xs[iy], xs[iy + 1]
			local mx, my = (x0 + x1) / 2, (y0 + y1) / 2
			-- the diagonal that matches the true cut at the cell's middle
			local diagA = (top(x0, y0) + top(x1, y1)) / 2
			local tris
			if abs(diagA - top(mx, my)) < 1e-12 then
				tris = { { { x0, y0 }, { x1, y0 }, { x1, y1 } }, { { x0, y0 }, { x1, y1 }, { x0, y1 } } }
			else
				tris = { { { x0, y0 }, { x1, y0 }, { x0, y1 } }, { { x1, y0 }, { x1, y1 }, { x0, y1 } } }
			end
			for _, tri in ipairs(tris) do
				local poly = clip(tri)
				if #poly >= 3 then
					local pts, uv = {}, {}
					for k, q in ipairs(poly) do
						pts[k] = { q[1], q[2], top(q[1], q[2]) }
						uv[k] = { q[1] / w + 0.5, q[2] / w + 0.5 }
					end
					-- the facet's own normal, turned up
					local A, B, C = pts[1], pts[2], pts[3]
					local ux, uy, uz = B[1] - A[1], B[2] - A[2], B[3] - A[3]
					local vx, vy, vz = C[1] - A[1], C[2] - A[2], C[3] - A[3]
					local nx, ny, nz = uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx
					if nz < 0 then nx, ny, nz = -nx, -ny, -nz end
					if #pts > 3 then fan(m, pts, uv, nx, ny, nz, 1) else face(m, pts, uv, nx, ny, nz, 1) end
				end
			end
		end
	end
	return m
end

-- The king: wood.block's octagon and eased foot, its top carved into the crown (no ease
-- on the carved top; its points are the wood's own edges).
function wood.king(w, h, bevel)
	local a, e = w / 2, min(wood.EASE, h / 4)
	local c = cut(w, bevel)
	local L = wood.layout(w, c)
	local d = wood.crownCut * h
	local z0, z1 = -h / 2, h / 2
	local ci = max(c - e * (2 - sqrt(2)), 0.0002)
	local m = newMesh()
	local function top(x, y) return z1 - crownDepth(x, y, w, d) end
	-- each of the eight sides as a run of points along it: a face's own breaks (the
	-- grooves' bottoms and its middle) and a chamfer's middle, where the cut's two ways meet
	local outer, inner = octagon(a, c), octagon(a - e, ci)
	local footRing = {}
	for i = 1, 8 do
		local j = i % 8 + 1
		local P, Q, Pi, Qi = outer[i], outer[j], inner[i], inner[j]
		local ts = { 0 }
		if i % 2 == 1 then
			-- a face: where it crosses x or y = -w/4, 0, w/4 (the side's run is along one axis)
			local ax = (abs(P[1] - Q[1]) > abs(P[2] - Q[2])) and 1 or 2
			local list = {}
			for _, q in ipairs { -w / 4, 0, w / 4 } do
				local t = (q - P[ax]) / (Q[ax] - P[ax])
				if t > 1e-9 and t < 1 - 1e-9 then list[#list + 1] = t end
			end
			table.sort(list)
			for _, t in ipairs(list) do ts[#ts + 1] = t end
		else
			ts[#ts + 1] = 0.5
		end
		ts[#ts + 1] = 1
		local u0, u1 = L.edges[i], L.edges[i + 1]
		local ox, oy = normalize((P[1] + Q[1]) / 2, (P[2] + Q[2]) / 2, 0)
		for k = 1, #ts - 1 do
			local t0, t1 = ts[k], ts[k + 1]
			local A = { P[1] + (Q[1] - P[1]) * t0, P[2] + (Q[2] - P[2]) * t0 }
			local B = { P[1] + (Q[1] - P[1]) * t1, P[2] + (Q[2] - P[2]) * t1 }
			local Ai = { Pi[1] + (Qi[1] - Pi[1]) * t0, Pi[2] + (Qi[2] - Pi[2]) * t0 }
			local Bi = { Pi[1] + (Qi[1] - Pi[1]) * t1, Pi[2] + (Qi[2] - Pi[2]) * t1 }
			local ua, ub = u0 + (u1 - u0) * t0, u0 + (u1 - u0) * t1
			local za, zb = top(A[1], A[2]), top(B[1], B[2])
			face(m, { { A[1], A[2], z0 + e }, { B[1], B[2], z0 + e }, { B[1], B[2], zb }, { A[1], A[2], za } },
				{ { ua, e / h }, { ub, e / h }, { ub, (zb - z0) / h }, { ua, (za - z0) / h } }, ox, oy, 0, 0)
			face(m, { { A[1], A[2], z0 + e }, { B[1], B[2], z0 + e }, { Bi[1], Bi[2], z0 }, { Ai[1], Ai[2], z0 } },
				{ { ua, e / h }, { ub, e / h }, { ub, 0 }, { ua, 0 } }, ox, oy, -1, 0)
			footRing[#footRing + 1] = { Ai[1], Ai[2], z0 }
		end
	end
	local fuv = {}
	for i, p in ipairs(footRing) do fuv[i] = { p[1] / w + 0.5, p[2] / w + 0.5 } end
	fan(m, footRing, fuv, 0, 0, -1, 2)
local lim = 2 * a - c
	local function clip(poly)
		-- keep |x| + |y| <= 2a - c (the four chamfers)
		for _, sx in ipairs { 1, -1 } do
			for _, sy in ipairs { 1, -1 } do
				local out = {}
				for i = 1, #poly do
					local p, q = poly[i], poly[i % #poly + 1]
					local fp, fq = sx * p[1] + sy * p[2] - lim, sx * q[1] + sy * q[2] - lim
					if fp <= 1e-12 then out[#out + 1] = p end
					if (fp < -1e-12 and fq > 1e-12) or (fp > 1e-12 and fq < -1e-12) then
						local t = fp / (fp - fq)
						out[#out + 1] = { p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t }
					end
				end
				poly = out
				if #poly < 3 then return poly end
			end
		end
		return poly
	end
	return crown(m,w,top,clip)
end

-- Join successive sections of each tooth. At the groove bottoms the
-- nine sections share edges. Above them the exposed faces are the actual
-- saw cuts. Only the four outside corners have a rounded quadrant.
local function cutTop(m,b,L,p)
	local n,w,h = tw.piece.segments,2*b.hx,2*b.hz
	local tangent = b.hx-b.sideRadius
	local function uv(q) return {q[1]/w+0.5,q[2]/w+0.5} end
	local function section(ix,iy,row,ring)
		local pts = {}
		for q=0,3 do
			local right,back = q==0 or q==3,q<2
			local x,y = right and ix+1 or ix,back and iy+1 or iy
			if (x==1 or x==6) and (y==1 or y==6) then
				for i=0,n do
					local r = ring[q*(n+1)+i+1]
					pts[#pts+1] = {r[1],r[2],row.z,q,i}
				end
			else
				pts[#pts+1] = {row[x],row[y],row.z,q,n}
			end
		end
		return pts
	end
	local function join(a,b,c,d)
		local ux,uy = b[1]-a[1],b[2]-a[2]
		local vx,vy,vz = d[1]-a[1],d[2]-a[2],d[3]-a[3]
		local nx,ny,nz = uy*vz,-ux*vz,ux*vy-uy*vx
		local q,i = a[4],a[5]
		local u,v
		if i<n then
			local f = 2*q+2
			local du = (L.edges[f+1]-L.edges[f])/n
			u,v = L.edges[f]+i*du,L.edges[f]+(i+1)*du
		elseif math.abs(a[1])>=tangent and ux==0 or math.abs(a[2])>=tangent and uy==0 then
			local first = L.edges[1+2*((q+1)%4)]
			local x,y = normalize(ux,uy,0)
			u,v = first+(tangent+x*a[1]+y*a[2])/L.total,first+(tangent+x*b[1]+y*b[2])/L.total
		end
		if u then
			local lo,hi = a[3]/h+0.5,d[3]/h+0.5
			face(m,{a,b,c,d},{{u,lo},{v,lo},{v,hi},{u,hi}},nx,ny,nz,0)
		else
			face(m,{a,b,c,d},{uv(a),uv(b),uv(c),uv(d)},nx,ny,nz,1)
		end
	end
	local rings = {}
	for i,row in ipairs(p.rows) do rings[i] = tw.piece.ring(b,b.hx-row[6]) end
	for ix=1,5,2 do
		for iy=1,5,2 do
			local prev
			for i,row in ipairs(p.rows) do
				local pts = section(ix,iy,row,rings[i])
				if prev then
					for j,a in ipairs(prev) do
						local k = j%#prev+1
						join(a,prev[k],pts[k],pts[j])
					end
				end
				prev = pts
			end
			local cap = {}
			for i,q in ipairs(prev) do cap[i]=uv(q) end
			face(m,prev,cap,0,0,1,1)
		end
	end
	return m
end

-- The same inset curve as contact, with a quarter-circle return at
-- each end. Keep the earlier uncut contact top for the control only.
local function roundedBlock(b, carved, profile)
	local m, e, h, w = newMesh(), b.endRadius, b.hz, 2*b.hx
	local ring, n = tw.piece.ring(b,0), tw.piece.segments
	table.insert(ring,1,table.remove(ring))
	local L = wood.layout(w,b.sideRadius,true)
	local function top(x,y) return h - crownDepth(x,y,w,2*h*b.crownCut) end
	local function levels(sign)
		local rows = {}
		for step = 0, 4 do
			local a = pi*step/8
			local z, inset = sign*(h-e+e*sin(a)), e*(1-cos(a))
			local row = {}
			for i,q in ipairs(ring) do row[i] = { q[1]-inset*q[3], q[2]-inset*q[4], z } end
			rows[step+1] = row
		end
		return rows
	end
	local bottom, upper = levels(-1), levels(1)
	local function side(a,b,c,d,u,v,ox,oy,oz)
		face(m,{a,b,c,d},{{u,(a[3]+h)/(2*h)},{v,(b[3]+h)/(2*h)},
			{v,(c[3]+h)/(2*h)},{u,(d[3]+h)/(2*h)}},ox,oy,oz,0)
	end
	local function cap(row,sign)
		local uv = {}
		for i,q in ipairs(row) do uv[i] = { q[1]/w+0.5, q[2]/w+0.5 } end
		face(m,row,uv,0,0,sign,sign == 1 and 1 or 2)
	end
	for i,p in ipairs(ring) do
		local j = i % #ring + 1
		local q = ring[j]
		local normalX,normalY = normalize(p[3]+q[3],p[4]+q[4],0)
		local f, k = 1+2*((i-1)//(n+1)), (i-1)%(n+1)
		local u, v = L.edges[f], L.edges[f+1]
		if k>0 then
			local step = (L.edges[f+2]-v)/n
			u,v = v+(k-1)*step, v+k*step
		end
		for step=1,4 do
			local a = pi*(step-0.5)/8
			for sign=-1,carved and -1 or 1,2 do
				local rows = sign == 1 and upper or bottom
				local from,to = rows[step],rows[step+1]
				side(from[i],from[j],to[j],to[i],u,v,normalX*cos(a),normalY*cos(a),sign*sin(a))
			end
		end
		if not carved then
			side(bottom[1][i],bottom[1][j],upper[1][j],upper[1][i],u,v,normalX,normalY,0)
		elseif profile then
			local points,uv = {bottom[1][i],bottom[1][j]}, {{u,e/(2*h)},{v,e/(2*h)}}
			local t = 0.5-profile.groove/(w-2*b.sideRadius)
			for _,s in ipairs(k==0 and {1,1-t,t,0} or {1,0}) do
				points[#points+1] = {p[1]+s*(q[1]-p[1]),p[2]+s*(q[2]-p[2]),profile.base}
				uv[#uv+1] = {u+s*(v-u),(profile.base+h)/(2*h)}
			end
			face(m,points,uv,normalX,normalY,0,0)
		else
			-- The four straight sides cross three crown break points.
			local stops = {0,1}
			if k == 0 then
				local t = (b.hx-b.sideRadius-w/4)/(w-2*b.sideRadius)
				stops = {0,t,0.5,1-t,1}
			end
			-- Fan from the first base corner. Only split the upper edge so
			-- the bottom edge still matches the continuous return below it.
			local points,uv = {bottom[1][i],bottom[1][j]}, {{u,e/(2*h)},{v,e/(2*h)}}
			for j=#stops,1,-1 do
				local t = stops[j]
				local x,y = p[1]+t*(q[1]-p[1]),p[2]+t*(q[2]-p[2])
				local z = top(x,y)
				points[#points+1] = {x,y,z}
				uv[#uv+1] = {u+t*(v-u),(z+h)/(2*h)}
			end
			face(m,points,uv,normalX,normalY,0,0)
		end
	end
	cap(bottom[5],-1)
	if not carved then cap(upper[5],1); return m end
	if profile then return cutTop(m,b,L,profile) end
	return crown(m,w,top,function(poly)
		for i,r in ipairs(ring) do
			local s = ring[i%#ring+1]
			local nx,ny = normalize(s[2]-r[2],r[1]-s[1],0)
			local out = {}
			for j,a in ipairs(poly) do
				local b = poly[j%#poly+1]
				local da = nx*(a[1]-r[1])+ny*(a[2]-r[2])
				local db = nx*(b[1]-r[1])+ny*(b[2]-r[2])
				if da <= 1e-12 then out[#out+1] = a end
				if (da < -1e-12 and db > 1e-12) or (db < -1e-12 and da > 1e-12) then
					local t = da/(da-db)
					out[#out+1] = {a[1]+t*(b[1]-a[1]),a[2]+t*(b[2]-a[2])}
				end
			end
			poly = out
			if #poly < 3 then break end
		end
		return poly
	end)
end

-- The painted kubb sets (the web's src/render/palette.js SETS, the reference): only the
-- head of a kubb and the king's head are painted; the bodies stay bare wood. Each band
-- { from, to, rgb } as fractions of the piece's height from its foot. detail is what a
-- client may draw on the head band (stars, cross, wave, cheese), emblem the king's mark;
-- the 3D paint does not draw them yet.
wood.sets = {
	nasa = {
		bands = { { 0.74, 1, 0xede9d8 }, { 0.87, 0.97, 0x29425b }, { 0.66, 0.72, 0xcc5237 } },
		head = 0x29425b, detail = "stars", detailRgb = 0xffffff, emblem = "star", emblemRgb = 0xefe4c7,
	},
	usa = {
		bands = { { 0.8, 1, 0x1f3a7a }, { 0.71, 0.75, 0xc8102e }, { 0.62, 0.66, 0xc8102e } },
		head = 0x1f3a7a, detail = "stars", detailRgb = 0xffffff, emblem = "star", emblemRgb = 0xffffff,
	},
	sweden = {
		bands = { { 0.9, 1, 0x006aa7 }, { 0.76, 0.86, 0x006aa7 }, { 0.86, 0.9, 0xfecc02 } },
		head = 0x006aa7, detail = "cross", detailRgb = 0xfecc02, emblem = "cross", emblemRgb = 0xfecc02,
	},
	minnesota = {
		bands = { { 0.76, 1, 0x0b2a55 } },
		head = 0x0b2a55, detail = "wave", detailRgb = 0x7ec8e3, emblem = "northstar", emblemRgb = 0xffffff,
	},
	wisconsin = {
		bands = { { 0.78, 1, 0xf7c33b }, { 0.73, 0.78, 0xc5050c } },
		head = 0xf7c33b, detail = "cheese", detailRgb = 0xd9961a, emblem = "cheese", emblemRgb = 0xd9961a,
	},
}

-- The wood and the scenes' paint.
wood.WOOD = 0xdcb47e
wood.MARS_WOOD = 0xe2c9a0
wood.CROWN = 0xc9a227 -- the king's crown, gold, in the daylit scenes
-- A scene's line down the middle of each chamfer (m): Techno's light, Black & White's ink.
wood.edgeLine = { neon = 0.004, bw = 0.003 }
-- Techno (neon): the wood near black, each team's edges lit, the king's in its own colour.
wood.neon = { body = 0x071920, team = { A = 0xffc94a, B = 0xcf8bff }, king = 0xff5c9d, baton = 0x2be4ff }
-- Camping (night): the pieces glow.
wood.night = { kubb = 0x5ff0d2, king = 0xffcf5c, baton = 0xc8d2da, crown = 0xfff0b0 }
-- A baton's rings near each end (Techno's light, Black & White's ink): each ring's middle
-- this far from an end (m), and its width.
wood.ringAt = { 0.004, 0.03 }
wood.ring = 0.006
-- A stake's eased rim (m), top and foot (1.13.8).
wood.stakeRim = tw.piece.kinds.stake.rim

local function rect(list, u0, u1, v0, v1, rgb)
	list[#list + 1] = { max(u0, 0), min(u1, 1), max(v0, 0), min(v1, 1), rgb }
end

-- A span of u that may run past 0 or 1, as one or two rects.
local function wrapRect(list, u0, u1, v0, v1, rgb)
	if u0 < 0 then rect(list, u0 + 1, 1, v0, v1, rgb); u0 = 0 end
	if u1 > 1 then rect(list, 0, u1 - 1, v0, v1, rgb); u1 = 1 end
	rect(list, u0, u1, v0, v1, rgb)
end

local function block(king, set, look, team, w, h, bevel, radius)
	local c = radius or cut(w, bevel)
	local L = wood.layout(w, c, radius)
	local light, roughness, body, crown = "lit", 0.72, wood.WOOD, wood.CROWN
	local edge, bands = nil, {}
	if look == "night" then
		light, roughness, body, crown = "unlit", 1, king and wood.night.king or wood.night.kubb, wood.night.crown
	elseif look == "bw" then
		light, roughness, body, crown = "unlit", 1, 0xffffff, 0x000000
		edge = { 0x000000, wood.edgeLine.bw }
	elseif look == "neon" then
		light, roughness, body, crown = "unlit", 0.3, wood.neon.body, wood.neon.king
		edge = { king and wood.neon.king or (wood.neon.team[team or "A"] or wood.neon.team.A), wood.edgeLine.neon }
	else
		if look == "mars" then body = wood.MARS_WOOD end
		local s = wood.sets[set]
		if s then bands = s.bands end
	end
	local sides = { base = body, rects = {} }
	local top = { base = body, rects = {} }
	local foot = { base = body, rects = {} }
	-- the set's bands, widest first as the set lists them; a band to the top paints the top
	for _, b in ipairs(bands) do
		rect(sides.rects, 0, 1, b[1], b[2], b[3])
		if b[2] >= 1 then top.base = b[3] end
	end
	-- a line down the middle of each chamfer, and the eased ends' edges
	if edge then
		local ease = wood.EASE / h
		local half = edge[2] / 2 / L.total
		for k = 0, 3 do
			local mid = (L.edges[2 * k + 2] + L.edges[2 * k + 3]) / 2
			wrapRect(sides.rects, mid - half, mid + half, 0, 1, edge[1])
		end
		rect(sides.rects, 0, 1, 0, ease, edge[1])
		rect(sides.rects, 0, 1, 1 - ease, 1, edge[1])
	end
	if king then
		-- the crown: the carved points (wood.king), from the notches' bottom up, and the
		-- carved top, all in the crown's colour
		rect(sides.rects, 0, 1, 1 - wood.crownCut, 1, crown)
		top.base, top.rects = crown, {}
	end
	return { light = light, roughness = roughness, sides = sides, top = top, foot = foot }
end

local function baton(look, length)
	local light, roughness, body, ring = "lit", 0.72, wood.WOOD, nil
	if look == "night" then
		light, roughness, body = "unlit", 1, wood.night.baton
	elseif look == "bw" then
		light, roughness, body, ring = "unlit", 1, 0xffffff, 0x000000
	elseif look == "neon" then
		light, roughness, body, ring = "unlit", 0.3, wood.neon.body, wood.neon.baton
	elseif look == "mars" then
		roughness, body = 0.7, wood.MARS_WOOD
	end
	local sides = { base = body, rects = {} }
	if ring then
		for _, at in ipairs(wood.ringAt) do
			for _, y in ipairs { at, length - at } do
				rect(sides.rects, 0, 1, (y - wood.ring / 2) / length, (y + wood.ring / 2) / length, ring)
			end
		end
	end
	return { light = light, roughness = roughness, sides = sides }
end

-- A stake's paint (1.13.8): the scene's stake tones (core/palette), its sides lit and its
-- top the lit top; Camping's and Techno's glow, unlit.
local function stake(look)
	local st = tw.palette.of(look).stake
	local unlit = look == "night" or look == "neon" or look == "bw"
	local sides = { base = st.light, rects = {} }
	-- Black & White: white on white ground, so the shaded half of it is ink (as the flat
	-- renderer draws it: its light side and its shade side)
	if look == "bw" then rect(sides.rects, 0.25, 0.75, 0, 1, st.shade) end
	return { light = unlit and "unlit" or "lit", roughness = unlit and 1 or 0.72,
		sides = sides, halo = st.halo }
end

-- A piece's paint. kind "kubb", "king", "baton" or "stake"; set a wood.sets id (anything else is
-- plain wood); look a scene's look (core/scenes ids: "night", "bw", "neon", "mars"; any
-- other is daylit wood); team "A" or "B" (Techno's kubbs); size { w, h, bevel } for a
-- block, { length } for a baton.
function wood.paint(kind, set, look, team, size)
	if kind == "stake" then return stake(look) end
	if kind == "baton" then return baton(look, size.length) end
	return block(kind == "king", set, look, team, size.w, size.h, size.bevel, size.sideRadius)
end

-- The pieces as the engine plays them now (core/body's kinds and its tune: the bevel
-- and the baton's rim where the tune turns them on).
function wood.size(kind)
	if kind == "stake" then
		-- what stands above the ground: world.tune's height, core/pitch's post radius
		return { length = tw.world and tw.world.tune.stakeHeight or tw.piece.kinds.stake.length, r = tw.pitch.stakeRadius, rim = wood.stakeRim }
	end
	local k = tw.body.kinds[kind]
	assert(k, "no model for " .. tostring(kind))
	local t = tw.body.tune
	if kind == "baton" then
		return { length = k.length, r = k.r, rim = t.batonEnd > 0 and t.batonRim or k.r }
	end
	if t.rounded > 0 then
		return { w = 2*k.hx, h = 2*k.hz, bevel = 0, sideRadius = k.sideRadius, endRadius = k.endRadius }
	end
	return { w = 2 * k.hx, h = 2 * k.hz, bevel = t.bevel > 0 and t.bevelSize or 0 }
end

-- A piece's model: { kind, size, mesh, paint }.
function wood.piece(kind, set, look, team)
	local size = wood.size(kind)
	local mesh
	if kind == "baton" or kind == "stake" then
		mesh = wood.baton(size.length, size.r, size.rim, kind == "stake" and 16 or nil)
	elseif size.sideRadius then
		local k = tw.body.kinds[kind]
		mesh = roundedBlock(k,kind=="king",k.crownCut and tw.body.tune.crown>0 and tw.piece.crown(k))
	elseif kind == "king" then
		mesh = wood.king(size.w, size.h, size.bevel)
	else
		mesh = wood.block(size.w, size.h, size.bevel)
	end
	return { kind = kind, size = size, mesh = mesh, paint = wood.paint(kind, set, look, team, size) }
end

-- Project these vertices for a flat client's silhouette and shadow. Deduplicate
-- the mesh seams once, in model space, well below the tessellation error.
local function outline(mesh)
	local pts, seen, v = {}, {}, mesh.positions
	for i=1,#v,3 do
		local key = string.format("%.7f,%.7f,%.7f",v[i],v[i+1],v[i+2])
		if not seen[key] then
			seen[key] = true
			pts[#pts+1] = {v[i],v[i+1],v[i+2]}
		end
	end
	return pts
end

-- The inspector draws the contact surface over the King's crown.
function wood.kingEnvelope()
	if tw.body.tune.crown>0 and tw.body.tune.rounded>0 then return wood.piece("king").mesh end
	return roundedBlock(tw.piece.kinds.king,false)
end

-- Orthographic outline of a crown face. Across the full width, give
-- the fraction of cut depth below the tips, including the eased ends.
local function crownProfile(p)
	local rows,points = p.rows,{}
	local function point(x,depth)
		points[#points+1] = {(x+p.a)/(2*p.a),depth}
	end
	for i=2,#rows do point(rows[i][1],(p.h-rows[i].z)/p.depth) end
	local top = rows[#rows]
	point(top[2],0)
	point(rows[1][2],1)
	point(top[3],0)
	point(top[4],0)
	point(rows[1][5],1)
	point(top[5],0)
	for i=#rows,2,-1 do point(rows[i][6],(p.h-rows[i].z)/p.depth) end
	return points
end

-- Once per engine instance. Normalised only by the client camera, never
-- by a scene or by a different engine used for an older replay.
function wood.geometry()
	local profiles = {}
	for _,kind in ipairs{"kubb","king","baton","stake"} do
		local b = tw.body.new(kind)
		local p = wood.size(kind)
		p.static = b.static or false
		if not p.static then
			p.mass, p.inertia = b.m, {b.Ix,b.Iy,b.Iz}
			p.center = {0,0,0}
		end
		if kind == "king" then p.crownDepth = p.h*wood.crownCut end
		if b.crown then
			p.crownDepth,p.crownTip,p.crownGroove = b.crown.depth,b.crown.tip,b.crown.groove
			p.crownProfile = crownProfile(b.crown)
		end
		if b.properties then
			p.volume,p.profileCenterZ = b.properties.volume,b.properties.centerZ
		end
		if b.sideRadius then
			p.section = tw.piece.ring(b,0)
			p.endSection = tw.piece.ring(b,b.endRadius)
		end
		p.outline = outline(wood.piece(kind).mesh)
		profiles[kind] = p
	end
	return profiles
end

tw.wood = wood
