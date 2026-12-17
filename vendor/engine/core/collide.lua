-- Contact generation (narrow phase). Pure Lua: no playdate.*.
--
-- Contacts go into one reused buffer of parallel arrays (no tables per
-- contact). A contact is between body A and body B (B = false for the
-- ground), at world point P on A, with unit normal N pointing from B toward
-- A, and separation `sep` (negative = overlapping). Contacts are made a little
-- before touching (speculative, within `margin`), so fast pieces do not pass
-- through each other between steps.
--
-- Shapes (DESIGN 5):
--   box vs ground       the eight corners
--   capsule vs ground   the two end spheres (on a plane the lowest points of
--                       a capsule are always at its end spheres, so a baton
--                       lying flat rests on both and rolls about its axis)
--   capsule vs box      the closest points of the segment and the box, plus
--                       each end sphere, so a baton lying across a kubb rests
--   box vs box          corners of each box inside (or near) the other, plus
--                       edge on edge: the closest points of two crossing
--                       edges, and the points where crossed faces' edges
--                       cross (collide.boxBox)
--   capsule vs capsule  closest points of the two segments
import "core/tw"
import "core/roundcontact"

local sqrt, abs = math.sqrt, math.abs

local collide = {}

-- The contact buffer.
local C = {
	n = 0,
	A = {}, B = {}, slot = {},
	px = {}, py = {}, pz = {},
	nx = {}, ny = {}, nz = {},
	sep = {},
	-- (world.tune.islands) a pair contact's feature: which corner, edge, clipped point or
	-- baton point of the pair it is, so the solver can find it again next step (or
	-- substep) and warm start it. Set by every narrow phase that makes pair contacts;
	-- the ground's contacts have their slots instead.
	feat = {},
}
collide.C = C

function collide.reset()
	C.n = 0
end

local cA, cB, cSlot = C.A, C.B, C.slot
local cPx, cPy, cPz, cNx, cNy, cNz, cSep = C.px, C.py, C.pz, C.nx, C.ny, C.nz, C.sep
local cFeat = C.feat
-- the feature id the next contact made gets (each narrow phase sets it before it adds)
local FEAT = 0

local function add(a, b, px, py, pz, nx, ny, nz, sep, slot)
	local i = C.n + 1
	C.n = i
	cA[i], cB[i], cSlot[i] = a, b, slot
	cFeat[i] = FEAT
	cPx[i], cPy[i], cPz[i] = px, py, pz
	cNx[i], cNy[i], cNz[i] = nx, ny, nz
	cSep[i] = sep
end
collide.add = add

local SX = { -1, 1, 1, -1, -1, 1, 1, -1 }
local SY = { -1, -1, 1, 1, -1, -1, 1, 1 }
local SZ = { -1, -1, -1, -1, 1, 1, 1, 1 }
collide.SX, collide.SY, collide.SZ = SX, SY, SZ

-- The functions below run for every pair and corner of every step, so they
-- write out add, pointBox, the extents and math.abs instead of calling them
-- (on the device a Lua call costs about 9 us, a C call about 4 us; see
-- docs/notes/physics.md, "Physics"). The arithmetic is the same, term for term.

-- Box b against the ground plane z = 0: each corner below `margin`. A bevelled box
-- (body.tune.bevel: b.bevel > 0) meets it with its sixteen vertices (groundPrism, below).
local groundPrism, prismPrism
function collide.groundBox(b, margin)
	if b.sideRadius then return tw.roundcontact.ground(C,b,margin,SX,SY,SZ) end
	if b.bevel > 0 then return groundPrism(b, margin) end
	local hx, hy, hz = b.hx, b.hy, b.hz
	local r31, r32, r33 = b.r31, b.r32, b.r33
	local z0 = b.z
	local x0, y0 = b.x, b.y
	local az, bz, cz = r31 * hx, r32 * hy, r33 * hz
	-- quick reject: the lowest corner is above the margin
	local aaz, abz, acz = az, bz, cz
	if aaz < 0 then aaz = -aaz end
	if abz < 0 then abz = -abz end
	if acz < 0 then acz = -acz end
	if z0 - (aaz + abz + acz) >= margin then return end
	local ax, ay = b.r11 * hx, b.r21 * hx
	local bx, by = b.r12 * hy, b.r22 * hy
	local cx, cy = b.r13 * hz, b.r23 * hz
	local i = C.n
	for k = 1, 8 do
		local sx, sy, sz = SX[k], SY[k], SZ[k]
		local pz = z0 + sx * az + sy * bz + sz * cz
		if pz < margin then
			i = i + 1
			cA[i], cB[i], cSlot[i] = b, false, k
			cPx[i], cPy[i], cPz[i] = x0 + sx * ax + sy * bx + sz * cx, y0 + sx * ay + sy * by + sz * cy, pz
			cNx[i], cNy[i], cNz[i] = 0, 0, 1
			cSep[i] = pz
		end
	end
	C.n = i
end

-- Capsule b against the ground: its two end spheres. A baton with a real end
-- (body.tune.batonEnd: b.rim > 0) meets it with its rims (groundRim, below).
local groundRim
function collide.groundCapsule(b, margin, track)
	if (b.rim or 0) > 0 then return groundRim(b, margin, track) end
	local hl, r = b.hl, b.r
	local ax, ay, az = b.r13 * hl, b.r23 * hl, b.r33 * hl
	local z1, z2 = b.z - az - r, b.z + az - r
	if z1 < margin then add(b, false, b.x - ax, b.y - ay, z1, 0, 0, 1, z1, 1) end
	if z2 < margin then add(b, false, b.x + ax, b.y + ay, z2, 0, 0, 1, z2, 2) end
end

-- Closest point of box B to the world point p. Returns the distance from
-- the box surface (negative inside: minus the depth to the nearest face),
-- the world unit normal pointing out of the box toward p, and the box point.
-- (Written out again in cornersInto and sphereBox.)
local function pointBox(B, px, py, pz)
	if B.sideRadius then
		local x,y,z = px-B.x,py-B.y,pz-B.z
		local d,u,v,w = tw.piece.distance(B, B.r11*x+B.r21*y+B.r31*z,
			B.r12*x+B.r22*y+B.r32*z, B.r13*x+B.r23*y+B.r33*z)
		local nx,ny,nz = B.r11*u+B.r12*v+B.r13*w, B.r21*u+B.r22*v+B.r23*w, B.r31*u+B.r32*v+B.r33*w
		return d,nx,ny,nz,px-d*nx,py-d*ny,pz-d*nz
	end
	local dx, dy, dz = px - B.x, py - B.y, pz - B.z
	local r11, r12, r13, r21, r22, r23, r31, r32, r33 =
		B.r11, B.r12, B.r13, B.r21, B.r22, B.r23, B.r31, B.r32, B.r33
	local lx = r11 * dx + r21 * dy + r31 * dz
	local ly = r12 * dx + r22 * dy + r32 * dz
	local lz = r13 * dx + r23 * dy + r33 * dz
	local hx, hy, hz = B.hx, B.hy, B.hz
	local qx = lx > hx and hx or (lx < -hx and -hx or lx)
	local qy = ly > hy and hy or (ly < -hy and -hy or ly)
	local qz = lz > hz and hz or (lz < -hz and -hz or lz)
	local ex, ey, ez = lx - qx, ly - qy, lz - qz
	local d2 = ex * ex + ey * ey + ez * ez
	local nx, ny, nz, dist
	if d2 > 1e-14 then
		dist = sqrt(d2)
		nx, ny, nz = ex / dist, ey / dist, ez / dist
	else
		-- inside: the face of least penetration
		local px_, py_, pz_ = hx - abs(lx), hy - abs(ly), hz - abs(lz)
		if px_ <= py_ and px_ <= pz_ then
			nx, ny, nz, dist = (lx >= 0) and 1 or -1, 0, 0, -px_
			qx = nx * hx
		elseif py_ <= pz_ then
			nx, ny, nz, dist = 0, (ly >= 0) and 1 or -1, 0, -py_
			qy = ny * hy
		else
			nx, ny, nz, dist = 0, 0, (lz >= 0) and 1 or -1, -pz_
			qz = nz * hz
		end
	end
	return dist,
		r11 * nx + r12 * ny + r13 * nz, r21 * nx + r22 * ny + r23 * nz, r31 * nx + r32 * ny + r33 * nz,
		B.x + r11 * qx + r12 * qy + r13 * qz, B.y + r21 * qx + r22 * qy + r23 * qz, B.z + r31 * qx + r32 * qy + r33 * qz
end
collide.pointBox = pointBox

-- Half extent of box b along the unit world axis (lx, ly, lz).
local function extent(b, lx, ly, lz)
	if b.sideRadius then
		return tw.piece.extent(b,b.r11*lx+b.r21*ly+b.r31*lz,b.r12*lx+b.r22*ly+b.r32*lz,b.r13*lx+b.r23*ly+b.r33*lz)
	end
	return b.hx * abs(b.r11 * lx + b.r21 * ly + b.r31 * lz)
		+ b.hy * abs(b.r12 * lx + b.r22 * ly + b.r32 * lz)
		+ b.hz * abs(b.r13 * lx + b.r23 * ly + b.r33 * lz)
end
collide.extent = extent

-- The pair's reference normal: of the six face axes of A and B, the one
-- along which they overlap least (separating-axis test), pointing from B
-- toward A. Corners that end up inside the other box use it, rather than
-- the nearest face of that box alone: identical kubbs side by side have
-- corners lying exactly on each other's side planes, and the nearest-face
-- rule then pushes sideways.
local refX, refY, refZ, refK
local REF_COS = math.cos(math.rad(25)) -- a corner's own normal further off than this uses the reference
-- Returns the least overlap (negative = the gap along that axis).
local function referenceAxis(A, B)
	local dx, dy, dz = A.x - B.x, A.y - B.y, A.z - B.z
	local a11, a12, a13, a21, a22, a23, a31, a32, a33 =
		A.r11, A.r12, A.r13, A.r21, A.r22, A.r23, A.r31, A.r32, A.r33
	local b11, b12, b13, b21, b22, b23, b31, b32, b33 =
		B.r11, B.r12, B.r13, B.r21, B.r22, B.r23, B.r31, B.r32, B.r33
	local ahx, ahy, ahz, bhx, bhy, bhz = A.hx, A.hy, A.hz, B.hx, B.hy, B.hz
	local best = math.huge
	for k = 1, 6 do
		local lx, ly, lz
		if k == 1 then lx, ly, lz = a11, a21, a31
		elseif k == 2 then lx, ly, lz = a12, a22, a32
		elseif k == 3 then lx, ly, lz = a13, a23, a33
		elseif k == 4 then lx, ly, lz = b11, b21, b31
		elseif k == 5 then lx, ly, lz = b12, b22, b32
		else lx, ly, lz = b13, b23, b33 end
		local d = dx * lx + dy * ly + dz * lz
		local e1 = a11 * lx + a21 * ly + a31 * lz
		local e2 = a12 * lx + a22 * ly + a32 * lz
		local e3 = a13 * lx + a23 * ly + a33 * lz
		if e1 < 0 then e1 = -e1 end
		if e2 < 0 then e2 = -e2 end
		if e3 < 0 then e3 = -e3 end
		local f1 = b11 * lx + b21 * ly + b31 * lz
		local f2 = b12 * lx + b22 * ly + b32 * lz
		local f3 = b13 * lx + b23 * ly + b33 * lz
		if f1 < 0 then f1 = -f1 end
		if f2 < 0 then f2 = -f2 end
		if f3 < 0 then f3 = -f3 end
		local ad = d
		if ad < 0 then ad = -ad end
		local o = (ahx * e1 + ahy * e2 + ahz * e3) + (bhx * f1 + bhy * f2 + bhz * f3) - ad
		if o < best then
			best = o
			if d < 0 then lx, ly, lz = -lx, -ly, -lz end
			refX, refY, refZ, refK = lx, ly, lz, k
		end
	end
	return best
end

-- Corners of box A against box B (contacts on A, normals out of B).
-- (sx, sy, sz) is the reference normal from B toward A.
local function cornersInto(A, B, margin, sx_, sy_, sz_)
	local hx, hy, hz = A.hx, A.hy, A.hz
	local ax, ay, az = A.r11 * hx, A.r21 * hx, A.r31 * hx
	local bx, by, bz = A.r12 * hy, A.r22 * hy, A.r32 * hy
	local cx, cy, cz = A.r13 * hz, A.r23 * hz, A.r33 * hz
	local Ax, Ay, Az = A.x, A.y, A.z
	local Bx, By, Bz = B.x, B.y, B.z
	-- skip corners clearly outside B's bounding sphere plus margin
	local reach = B.radius + margin
	local reach2 = reach * reach
	local r11, r12, r13, r21, r22, r23, r31, r32, r33
	local Bhx, Bhy, Bhz
	local plane
	local i = C.n
	for k = 1, 8 do
		local sx, sy, sz = SX[k], SY[k], SZ[k]
		local px = Ax + sx * ax + sy * bx + sz * cx
		local py = Ay + sx * ay + sy * by + sz * cy
		local pz = Az + sx * az + sy * bz + sz * cz
		local ddx, ddy, ddz = px - Bx, py - By, pz - Bz
		if ddx * ddx + ddy * ddy + ddz * ddz < reach2 then
			if not r11 then
				r11, r12, r13, r21, r22, r23, r31, r32, r33 =
					B.r11, B.r12, B.r13, B.r21, B.r22, B.r23, B.r31, B.r32, B.r33
				Bhx, Bhy, Bhz = B.hx, B.hy, B.hz
			end
			-- pointBox(B, p), written out
			local lx = r11 * ddx + r21 * ddy + r31 * ddz
			local ly = r12 * ddx + r22 * ddy + r32 * ddz
			local lz = r13 * ddx + r23 * ddy + r33 * ddz
			local qx = lx > Bhx and Bhx or (lx < -Bhx and -Bhx or lx)
			local qy = ly > Bhy and Bhy or (ly < -Bhy and -Bhy or ly)
			local qz = lz > Bhz and Bhz or (lz < -Bhz and -Bhz or lz)
			local ex, ey, ez = lx - qx, ly - qy, lz - qz
			local d2 = ex * ex + ey * ey + ez * ez
			local lnx, lny, lnz, d
			if d2 > 1e-14 then
				d = sqrt(d2)
				lnx, lny, lnz = ex / d, ey / d, ez / d
			else
				-- inside: the face of least penetration
				local alx, aly, alz = lx, ly, lz
				if alx < 0 then alx = -alx end
				if aly < 0 then aly = -aly end
				if alz < 0 then alz = -alz end
				local px_, py_, pz_ = Bhx - alx, Bhy - aly, Bhz - alz
				if px_ <= py_ and px_ <= pz_ then
					lnx, lny, lnz, d = (lx >= 0) and 1 or -1, 0, 0, -px_
				elseif py_ <= pz_ then
					lnx, lny, lnz, d = 0, (ly >= 0) and 1 or -1, 0, -py_
				else
					lnx, lny, lnz, d = 0, 0, (lz >= 0) and 1 or -1, -pz_
				end
			end
			-- (a corner at margin or further adds nothing; a far corner can
			-- still lie on the reference plane, the back foot of a box leaning
			-- on another, but its distance is then margin too)
			if d < margin then
				local nx = r11 * lnx + r12 * lny + r13 * lnz
				local ny = r21 * lnx + r22 * lny + r23 * lnz
				local nz = r31 * lnx + r32 * lny + r33 * lnz
				if d <= 0 or nx * sx_ + ny * sy_ + nz * sz_ < REF_COS then
					-- inside, or near an edge of B: use the reference normal and
					-- the distance to B's face plane along it (never more than
					-- the true distance, so still a close contact). A corner
					-- outside B (d > 0) can lie behind that plane, past the face's
					-- edge, beside B: it is at most touching, never inside (1.0;
					-- a kubb propped on a lying kubb crept until such a corner read
					-- 3.1 mm deep while it was 2.4 mm clear, and the push for it
					-- kicked the pair awake every few tenths of a second, the Gym
					-- gate's unsettled throw at 15:101)
					if not plane then
						local e1 = r11 * sx_ + r21 * sy_ + r31 * sz_
						local e2 = r12 * sx_ + r22 * sy_ + r32 * sz_
						local e3 = r13 * sx_ + r23 * sy_ + r33 * sz_
						if e1 < 0 then e1 = -e1 end
						if e2 < 0 then e2 = -e2 end
						if e3 < 0 then e3 = -e3 end
						plane = Bx * sx_ + By * sy_ + Bz * sz_ + (Bhx * e1 + Bhy * e2 + Bhz * e3)
					end
					local dp = px * sx_ + py * sy_ + pz * sz_ - plane
					if d <= 0 and dp > 0 then dp = 0 end
					if d > 0 and dp < 0 then dp = 0 end
					d = dp
					nx, ny, nz = sx_, sy_, sz_
				end
				if d < margin then
					i = i + 1
					cA[i], cB[i], cSlot[i] = A, B, 0
					cFeat[i] = 100 + k
					cPx[i], cPy[i], cPz[i] = px, py, pz
					cNx[i], cNy[i], cNz[i] = nx, ny, nz
					cSep[i] = d
				end
			end
		end
	end
	C.n = i
end

-- Edge on edge (2026-11-16, the physics audit): two boxes can touch where
-- an edge of each crosses the other's, with no corner of either inside the
-- other. Two kinds, both met by the standard separating-axis test (Ericson,
-- Real-Time Collision Detection 4.4 and 5.1.9; ODE's dBoxBox):
--   - the nine edge axes (an edge direction of A crossed with one of B). If
--     one of them parts the boxes by `margin` there is nothing to add; if the
--     boxes overlap least along one (by EDGE_TOL less than along any face
--     axis), they meet edge on edge: one contact at the closest points of
--     the two edges that face each other, normal along that axis
--   - face on face with the faces crossed (a kubb lying across a lying kubb):
--     the incident face (of the other box, the one turned most against the
--     reference face) is clipped to the reference face, and each point where
--     one of its edges crosses a side of the reference face is a contact
-- Corners stay as they were, so a crossing within CLIP_TOL of a corner is
-- left to that corner. Boxes standing square to each other (every axis of A
-- within ALIGN of one of B's, a row of kubbs) have no edge axis that is not
-- also a face axis, so the nine are skipped for them.
local EDGE_TOL = 0.0005 -- m: an edge axis must overlap this much less than the best face axis
local CLIP_TOL = 0.001  -- m: crossings this close to a corner are the corner's
local ALIGN = 0.9995    -- cos of about 1.8 degrees
local ABX, ABY, ABZ = { 0, 0, 0 }, { 0, 0, 0 }, { 0, 0, 0 }

-- The incident face of box I clipped to face `rk` (1..3, an axis of box R)
-- of box R, the reference normal (nx, ny, nz) pointing out of that face
-- toward I: contacts on I where its edges cross the face's sides.
local function clipFace(I, R, rk, nx, ny, nz, margin)
	-- R's frame: U, V across the face (half sides hu, hv), the face plane
	local ux, uy, uz, vx, vy, vz, hu, hv, hw
	if rk == 1 then
		ux, uy, uz, vx, vy, vz = R.r12, R.r22, R.r32, R.r13, R.r23, R.r33
		hu, hv, hw = R.hy, R.hz, R.hx
	elseif rk == 2 then
		ux, uy, uz, vx, vy, vz = R.r11, R.r21, R.r31, R.r13, R.r23, R.r33
		hu, hv, hw = R.hx, R.hz, R.hy
	else
		ux, uy, uz, vx, vy, vz = R.r11, R.r21, R.r31, R.r12, R.r22, R.r32
		hu, hv, hw = R.hx, R.hy, R.hz
	end
	-- I's face turned most against the normal: its centre and two half edges
	local i11, i12, i13, i21, i22, i23, i31, i32, i33 =
		I.r11, I.r12, I.r13, I.r21, I.r22, I.r23, I.r31, I.r32, I.r33
	local d1 = i11 * nx + i21 * ny + i31 * nz
	local d2 = i12 * nx + i22 * ny + i32 * nz
	local d3 = i13 * nx + i23 * ny + i33 * nz
	local a1, a2, a3 = d1, d2, d3
	if a1 < 0 then a1 = -a1 end
	if a2 < 0 then a2 = -a2 end
	if a3 < 0 then a3 = -a3 end
	local fx, fy, fz, ex, ey, ez, gx, gy, gz
	if a1 >= a2 and a1 >= a3 then
		local s = (d1 > 0) and -I.hx or I.hx
		fx, fy, fz = i11 * s, i21 * s, i31 * s
		ex, ey, ez = i12 * I.hy, i22 * I.hy, i32 * I.hy
		gx, gy, gz = i13 * I.hz, i23 * I.hz, i33 * I.hz
	elseif a2 >= a3 then
		local s = (d2 > 0) and -I.hy or I.hy
		fx, fy, fz = i12 * s, i22 * s, i32 * s
		ex, ey, ez = i11 * I.hx, i21 * I.hx, i31 * I.hx
		gx, gy, gz = i13 * I.hz, i23 * I.hz, i33 * I.hz
	else
		local s = (d3 > 0) and -I.hz or I.hz
		fx, fy, fz = i13 * s, i23 * s, i33 * s
		ex, ey, ez = i11 * I.hx, i21 * I.hx, i31 * I.hx
		gx, gy, gz = i12 * I.hy, i22 * I.hy, i32 * I.hy
	end
	-- in R's frame (w: height above the face plane)
	local cx, cy, cz = I.x + fx - R.x, I.y + fy - R.y, I.z + fz - R.z
	local cu, cv = cx * ux + cy * uy + cz * uz, cx * vx + cy * vy + cz * vz
	local cw = cx * nx + cy * ny + cz * nz - hw
	local eu, ev, ew = ex * ux + ey * uy + ez * uz, ex * vx + ey * vy + ez * vz, ex * nx + ey * ny + ez * nz
	local gu, gv, gw = gx * ux + gy * uy + gz * uz, gx * vx + gy * vy + gz * vz, gx * nx + gy * ny + gz * nz
	-- the corners in order round the face: c + e + g, c - e + g, c - e - g, c + e - g
	local aew, agw = ew, gw
	if aew < 0 then aew = -aew end
	if agw < 0 then agw = -agw end
	if cw - aew - agw >= margin then return end -- the whole face is clear
	local aeu, agu, aev, agv = eu, gu, ev, gv
	if aeu < 0 then aeu = -aeu end
	if agu < 0 then agu = -agu end
	if aev < 0 then aev = -aev end
	if agv < 0 then agv = -agv end
	local au, av = cu, cv
	if au < 0 then au = -au end
	if av < 0 then av = -av end
	-- every corner within the face's sides: nothing crosses them
	if au + aeu + agu <= hu + CLIP_TOL and av + aev + agv <= hv + CLIP_TOL then return end
	local i = C.n
	for k = 1, 4 do
		local pu, pv, pw, qu, qv, qw
		if k == 1 then
			pu, pv, pw = cu + eu + gu, cv + ev + gv, cw + ew + gw
			qu, qv, qw = cu - eu + gu, cv - ev + gv, cw - ew + gw
		elseif k == 2 then
			pu, pv, pw = cu - eu + gu, cv - ev + gv, cw - ew + gw
			qu, qv, qw = cu - eu - gu, cv - ev - gv, cw - ew - gw
		elseif k == 3 then
			pu, pv, pw = cu - eu - gu, cv - ev - gv, cw - ew - gw
			qu, qv, qw = cu + eu - gu, cv + ev - gv, cw + ew - gw
		else
			pu, pv, pw = cu + eu - gu, cv + ev - gv, cw + ew - gw
			qu, qv, qw = cu + eu + gu, cv + ev + gv, cw + ew + gw
		end
		if pw < margin or qw < margin then
			-- the four sides: u = +hu, -hu, v = +hv, -hv. A crossing counts when
			-- one end is inside that side and the other outside, each by more
			-- than CLIP_TOL, and the point lies within the other two sides
			for side = 1, 4 do
				local ps, qs, h
				if side == 1 then ps, qs, h = pu, qu, hu
				elseif side == 2 then ps, qs, h = -pu, -qu, hu
				elseif side == 3 then ps, qs, h = pv, qv, hv
				else ps, qs, h = -pv, -qv, hv end
				local pin, qin = h - ps, h - qs -- > 0 inside
				if (pin > CLIP_TOL and qin < -CLIP_TOL) or (pin < -CLIP_TOL and qin > CLIP_TOL) then
					local t = pin / (pin - qin)
					local w = pw + t * (qw - pw)
					if w < margin then
						local u, v = pu + t * (qu - pu), pv + t * (qv - pv)
						local o, ho
						if side <= 2 then o, ho = v, hv else o, ho = u, hu end
						if o < 0 then o = -o end
						if o < ho - CLIP_TOL then
							local hn = hw + w
							i = i + 1
							cA[i], cB[i], cSlot[i] = I, R, 0
							cFeat[i] = 200 + 4 * k + side
							cPx[i] = R.x + u * ux + v * vx + hn * nx
							cPy[i] = R.y + u * uy + v * vy + hn * ny
							cPz[i] = R.z + u * uz + v * vz + hn * nz
							cNx[i], cNy[i], cNz[i] = nx, ny, nz
							cSep[i] = w
						end
					end
				end
			end
		end
	end
	C.n = i
end

function collide.boxBox(A, B, margin)
	if A.sideRadius or B.sideRadius then
		local overlap = referenceAxis(A,B)
		if overlap <= -margin then return end
		return tw.roundcontact.pair(C,A,B,margin,overlap,refX,refY,refZ)
	end
	if A.bevel > 0 or B.bevel > 0 then return prismPrism(A, B, margin) end
	-- separated along a face axis by margin or more: no corner of either box
	-- can come within margin of the other (every corner's distance is at
	-- least that gap), so there is nothing to add
	local best = referenceAxis(A, B)
	if best <= -margin then return end
	local nx, ny, nz, rk = refX, refY, refZ, refK
	-- the nine edge axes, unless the boxes stand square to each other
	local a11, a12, a13, a21, a22, a23, a31, a32, a33 =
		A.r11, A.r12, A.r13, A.r21, A.r22, A.r23, A.r31, A.r32, A.r33
	local b11, b12, b13, b21, b22, b23, b31, b32, b33 =
		B.r11, B.r12, B.r13, B.r21, B.r22, B.r23, B.r31, B.r32, B.r33
	local edge = false
	local exx, eyy, ezz, ei, ej
	local square = true
	for i = 1, 3 do
		local ax, ay, az
		if i == 1 then ax, ay, az = a11, a21, a31
		elseif i == 2 then ax, ay, az = a12, a22, a32
		else ax, ay, az = a13, a23, a33 end
		local c1 = ax * b11 + ay * b21 + az * b31
		local c2 = ax * b12 + ay * b22 + az * b32
		local c3 = ax * b13 + ay * b23 + az * b33
		if c1 < 0 then c1 = -c1 end
		if c2 < 0 then c2 = -c2 end
		if c3 < 0 then c3 = -c3 end
		if c1 < ALIGN and c2 < ALIGN and c3 < ALIGN then square = false break end
	end
	if not square then
		local dx, dy, dz = A.x - B.x, A.y - B.y, A.z - B.z
		local ahx, ahy, ahz, bhx, bhy, bhz = A.hx, A.hy, A.hz, B.hx, B.hy, B.hz
		local eBest = best - EDGE_TOL
		for i = 1, 3 do
			local ax, ay, az
			if i == 1 then ax, ay, az = a11, a21, a31
			elseif i == 2 then ax, ay, az = a12, a22, a32
			else ax, ay, az = a13, a23, a33 end
			for j = 1, 3 do
				local bx, by, bz
				if j == 1 then bx, by, bz = b11, b21, b31
				elseif j == 2 then bx, by, bz = b12, b22, b32
				else bx, by, bz = b13, b23, b33 end
				local lx, ly, lz = ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx
				local l2 = lx * lx + ly * ly + lz * lz
				if l2 > 1e-6 then
					-- the overlap along the axis left unnormalized (it is the true
					-- overlap times its length, at most 1): one no smaller than the
					-- best so far and not negative can be passed over without the
					-- square root
					local e1 = a11 * lx + a21 * ly + a31 * lz
					local e2 = a12 * lx + a22 * ly + a32 * lz
					local e3 = a13 * lx + a23 * ly + a33 * lz
					if e1 < 0 then e1 = -e1 end
					if e2 < 0 then e2 = -e2 end
					if e3 < 0 then e3 = -e3 end
					local f1 = b11 * lx + b21 * ly + b31 * lz
					local f2 = b12 * lx + b22 * ly + b32 * lz
					local f3 = b13 * lx + b23 * ly + b33 * lz
					if f1 < 0 then f1 = -f1 end
					if f2 < 0 then f2 = -f2 end
					if f3 < 0 then f3 = -f3 end
					local d = dx * lx + dy * ly + dz * lz
					local ad = d
					if ad < 0 then ad = -ad end
					local o = (ahx * e1 + ahy * e2 + ahz * e3) + (bhx * f1 + bhy * f2 + bhz * f3) - ad
					if o < 0 or o < eBest then
						local il = 1 / sqrt(l2)
						o = o * il
						if o <= -margin then return end -- parted along this edge axis
						if o < eBest then
							eBest = o
							if d < 0 then il = -il end
							exx, eyy, ezz, ei, ej = lx * il, ly * il, lz * il, i, j
							edge = true
						end
					end
				end
			end
		end
	end
	cornersInto(A, B, margin, nx, ny, nz)
	cornersInto(B, A, margin, -nx, -ny, -nz)
	if edge then
		-- edge on edge: A's edge along its axis ei nearest B, B's along ej nearest A
		local lx, ly, lz = exx, eyy, ezz
		ABX[1], ABY[1], ABZ[1] = a11, a21, a31
		ABX[2], ABY[2], ABZ[2] = a12, a22, a32
		ABX[3], ABY[3], ABZ[3] = a13, a23, a33
		local pax, pay, paz = A.x, A.y, A.z
		local h1, h2, h3 = A.hx, A.hy, A.hz
		for k = 1, 3 do
			if k ~= ei then
				local ax, ay, az = ABX[k], ABY[k], ABZ[k]
				local h = (k == 1) and h1 or ((k == 2) and h2 or h3)
				if ax * lx + ay * ly + az * lz > 0 then h = -h end
				pax, pay, paz = pax + ax * h, pay + ay * h, paz + az * h
			end
		end
		local dax, day, daz = ABX[ei], ABY[ei], ABZ[ei]
		local ha = (ei == 1) and h1 or ((ei == 2) and h2 or h3)
		ABX[1], ABY[1], ABZ[1] = b11, b21, b31
		ABX[2], ABY[2], ABZ[2] = b12, b22, b32
		ABX[3], ABY[3], ABZ[3] = b13, b23, b33
		local pbx, pby, pbz = B.x, B.y, B.z
		h1, h2, h3 = B.hx, B.hy, B.hz
		for k = 1, 3 do
			if k ~= ej then
				local bx, by, bz = ABX[k], ABY[k], ABZ[k]
				local h = (k == 1) and h1 or ((k == 2) and h2 or h3)
				if bx * lx + by * ly + bz * lz < 0 then h = -h end
				pbx, pby, pbz = pbx + bx * h, pby + by * h, pbz + bz * h
			end
		end
		local dbx, dby, dbz = ABX[ej], ABY[ej], ABZ[ej]
		local hb = (ej == 1) and h1 or ((ej == 2) and h2 or h3)
		-- closest points of the two edges (Ericson 5.1.9; both unit directions)
		local rx, ry, rz = pax - pbx, pay - pby, paz - pbz
		local b = dax * dbx + day * dby + daz * dbz
		local c = dax * rx + day * ry + daz * rz
		local f = dbx * rx + dby * ry + dbz * rz
		local s = (b * f - c) / (1 - b * b)
		if s < -ha then s = -ha elseif s > ha then s = ha end
		local t = f + s * b
		if t < -hb then t = -hb elseif t > hb then t = hb end
		s = t * b - c
		if s < -ha then s = -ha elseif s > ha then s = ha end
		local px, py, pz = pax + dax * s, pay + day * s, paz + daz * s
		local sep = (px - pbx - dbx * t) * lx + (py - pby - dby * t) * ly + (pz - pbz - dbz * t) * lz
		FEAT = 300 + 3 * ei + ej
		if sep < margin then add(A, B, px, py, pz, lx, ly, lz, sep, 0) end
	elseif rk <= 3 then
		-- A's face is the reference: B's face meets it (normal from A toward B)
		clipFace(B, A, rk, -nx, -ny, -nz, margin)
	else
		clipFace(A, B, rk - 3, nx, ny, nz, margin)
	end
end

-- ---------------------------------------------------------------------------
-- Bevelled kubbs and the king (body.tune.bevel, built switched off; 1.6.0 at the earliest; the owner's
-- photographs, owner-2026-11-28#s4, #s5): the four long edges cut flat by a chamfer of
-- legs b.bevel each way, the top and bottom edges sharp. The piece is an octagonal prism:
-- its ring, the cross-section, has the vertices (hx, hy - c), (hx - c, hy), (-hx + c, hy),
-- (-hx, hy - c), (-hx, -hy + c), (-hx + c, -hy), (hx - c, -hy), (hx, -hy + c) (V1 .. V8, c
-- the bevel), at z = -hz and +hz. Exact for a polyhedron:
--   - against the ground, its sixteen vertices (slots 1 .. 8 the ring at -hz, 9 .. 16 at +hz)
--   - against a box or another prism, the separating-axis test over the five directions
--     of each (local x, y, z and the two diagonals (x + y)/sqrt 2, (x - y)/sqrt 2: every
--     face normal and every edge direction of the prism is one of them), 10 face axes and
--     25 edge axes; then, on a face axis, the other piece's face turned most against it
--     clipped to the reference face (Sutherland and Hodgman), each clipped point within the
--     margin a contact; on an edge axis, the closest points of the two supporting edges.
-- A plain box met with a bevelled one is the same prism with a vanishing bevel. The baton
-- meets a kubb as before (rounded by collide.tune.batonRound, 1 cm on every edge, already
-- rounder than the bevel along the long edges): docs/notes/physics.md "The real pieces".
-- No tables: scratch arrays, reused.
local SQ <const> = math.sqrt(0.5)
local PFACE_TOL <const> = 0.0005  -- m: B's face is the reference only when it overlaps this much less than A's
local CEPS <const> = 1e-5         -- a box (bevel 0) is a prism with a bevel this small
local RLX, RLY = { 0, 0, 0, 0, 0, 0, 0, 0 }, { 0, 0, 0, 0, 0, 0, 0, 0 }   -- a ring, local
local P1X, P1Y, P1Z, P2X, P2Y, P2Z = {}, {}, {}, {}, {}, {}          -- clip buffers (world)
local RFX, RFY, RFZ = {}, {}, {}                                    -- the reference face (world)
-- the side faces' outward normals in the ring's plane, face k between V_k and V_k+1
local SNXL = { SQ, 0, -SQ, -1, -SQ, 0, SQ, 1 }
local SNYL = { SQ, 1, SQ, 0, -SQ, -1, -SQ, 0 }

local function ring(P)
	local hx, hy = P.hx, P.hy
	local c = P.bevel
	if c < CEPS then c = CEPS end
	RLX[1], RLY[1] = hx, hy - c
	RLX[2], RLY[2] = hx - c, hy
	RLX[3], RLY[3] = -hx + c, hy
	RLX[4], RLY[4] = -hx, hy - c
	RLX[5], RLY[5] = -hx, -hy + c
	RLX[6], RLY[6] = -hx + c, -hy
	RLX[7], RLY[7] = hx - c, -hy
	RLX[8], RLY[8] = hx, -hy + c
	return c
end

-- The prism's half extent along the unit world axis (lx, ly, lz).
local function pext(P, lx, ly, lz)
	local c = P.bevel
	if c < CEPS then c = CEPS end
	local a = P.r11 * lx + P.r21 * ly + P.r31 * lz
	local b = P.r12 * lx + P.r22 * ly + P.r32 * lz
	local z = P.r13 * lx + P.r23 * ly + P.r33 * lz
	if a < 0 then a = -a end
	if b < 0 then b = -b end
	if z < 0 then z = -z end
	local e1, e2 = P.hx * a + (P.hy - c) * b, (P.hx - c) * a + P.hy * b
	return P.hz * z + ((e1 > e2) and e1 or e2)
end

-- Direction k (1 x, 2 y, 3 z, 4 (x + y)/sqrt 2, 5 (x - y)/sqrt 2) of prism P, world.
local function pdir(P, k)
	if k == 1 then return P.r11, P.r21, P.r31 end
	if k == 2 then return P.r12, P.r22, P.r32 end
	if k == 3 then return P.r13, P.r23, P.r33 end
	if k == 4 then return SQ * (P.r11 + P.r12), SQ * (P.r21 + P.r22), SQ * (P.r31 + P.r32) end
	return SQ * (P.r11 - P.r12), SQ * (P.r21 - P.r22), SQ * (P.r31 - P.r32)
end

local function lpt(P, x, y, z)   -- a local point of P, world
	return P.x + P.r11 * x + P.r12 * y + P.r13 * z, P.y + P.r21 * x + P.r22 * y + P.r23 * z,
		P.z + P.r31 * x + P.r32 * y + P.r33 * z
end

-- The face of P along direction k with sign s (its outward normal s * dir k) into RF*:
-- returns its vertex count.
local function refFace(P, k, s)
	local c = ring(P)
	local hz = P.hz
	if k == 3 then
		for v = 1, 8 do
			local j = (s > 0) and v or (9 - v)
			RFX[v], RFY[v], RFZ[v] = lpt(P, RLX[j], RLY[j], s * hz)
		end
		return 8
	end
	-- the side face whose normal it is: x is face 8, y 2, D4 1, D5 7 (and the opposite for s < 0)
	local f = (k == 1) and 8 or ((k == 2) and 2 or ((k == 4) and 1 or 7))
	if s < 0 then f = (f + 3) % 8 + 1 end
	local g = f % 8 + 1
	RFX[1], RFY[1], RFZ[1] = lpt(P, RLX[f], RLY[f], -hz)
	RFX[2], RFY[2], RFZ[2] = lpt(P, RLX[g], RLY[g], -hz)
	RFX[3], RFY[3], RFZ[3] = lpt(P, RLX[g], RLY[g], hz)
	RFX[4], RFY[4], RFZ[4] = lpt(P, RLX[f], RLY[f], hz)
	return 4
end

-- The face of I turned most against the world normal (nx, ny, nz) into P1*: its count.
-- INCF: which face (-1 the end at +hz, -2 at -hz, 1 .. 8 a side).
local INCF = 0
local function incFace(I, nx, ny, nz)
	ring(I)
	local lx = I.r11 * nx + I.r21 * ny + I.r31 * nz
	local ly = I.r12 * nx + I.r22 * ny + I.r32 * nz
	local lz = I.r13 * nx + I.r23 * ny + I.r33 * nz
	local best, bf = lz, -1          -- the end at +hz has normal +z, dot lz; at -hz, -lz
	if -lz < best then best, bf = -lz, -2 end
	for f = 1, 8 do
		local d = SNXL[f] * lx + SNYL[f] * ly
		if d < best then best, bf = d, f end
	end
	local hz = I.hz
	INCF = bf
	if bf < 0 then
		local z = (bf == -1) and hz or -hz
		for v = 1, 8 do P1X[v], P1Y[v], P1Z[v] = lpt(I, RLX[v], RLY[v], z) end
		return 8
	end
	local g = bf % 8 + 1
	P1X[1], P1Y[1], P1Z[1] = lpt(I, RLX[bf], RLY[bf], -hz)
	P1X[2], P1Y[2], P1Z[2] = lpt(I, RLX[g], RLY[g], -hz)
	P1X[3], P1Y[3], P1Z[3] = lpt(I, RLX[g], RLY[g], hz)
	P1X[4], P1Y[4], P1Z[4] = lpt(I, RLX[bf], RLY[bf], hz)
	return 4
end

-- The supporting edge of P along its direction k, farthest along the world direction w:
-- its midpoint (world) and half length.
local function suppEdge(P, k, wx, wy, wz)
	local c = ring(P)
	local lx = P.r11 * wx + P.r21 * wy + P.r31 * wz
	local ly = P.r12 * wx + P.r22 * wy + P.r32 * wz
	local lz = P.r13 * wx + P.r23 * wy + P.r33 * wz
	local hx, hy, hz = P.hx, P.hy, P.hz
	local z = (lz >= 0) and hz or -hz
	if k == 3 then
		local best, bv = -math.huge, 1
		for v = 1, 8 do
			local d = RLX[v] * lx + RLY[v] * ly
			if d > best then best, bv = d, v end
		end
		local x, y, zz = lpt(P, RLX[bv], RLY[bv], 0)
		return x, y, zz, hz
	elseif k == 1 then
		local x, y, zz = lpt(P, 0, (ly >= 0) and hy or -hy, z)
		return x, y, zz, hx - c
	elseif k == 2 then
		local x, y, zz = lpt(P, (lx >= 0) and hx or -hx, 0, z)
		return x, y, zz, hy - c
	elseif k == 4 then
		-- along (x + y): the chamfers V3 V4 and V7 V8
		local mx, my = hx - 0.5 * c, -hy + 0.5 * c
		if -mx * lx - my * ly > mx * lx + my * ly then mx, my = -mx, -my end
		local x, y, zz = lpt(P, mx, my, z)
		return x, y, zz, SQ * c
	end
	-- along (x - y): the chamfers V1 V2 and V5 V6
	local mx, my = hx - 0.5 * c, hy - 0.5 * c
	if -mx * lx - my * ly > mx * lx + my * ly then mx, my = -mx, -my end
	local x, y, zz = lpt(P, mx, my, z)
	return x, y, zz, SQ * c
end

-- The separating-axis test of prisms A and B (prismPrism's): false when an axis parts them
-- by the margin or more; else the face axis of least overlap (AX_BEST, on piece AX_BW's
-- direction AX_BK, AX_BS the sign that points the reference face at the other piece) and,
-- when an edge axis overlaps less by EDGE_TOL, that edge pair (AX_EI of A, AX_EJ of B,
-- AX_EB its overlap, (AX_EX, AX_EY, AX_EZ) the axis from B toward A; AX_EI 0: none).
local AX_BEST, AX_BW, AX_BK, AX_BS = 0, 0, 0, 1
local AX_EB, AX_EI, AX_EJ, AX_EX, AX_EY, AX_EZ = 0, 0, 0, 0, 0, 0
-- prismAxis's working state: both pieces' rotations and extents read once into locals, and
-- their ten directions (1 .. 5 A's, 6 .. 10 B's, as pdir gives them) into DX, DY, DZ; pextAB
-- is pext(A, l) + pext(B, l) reckoned as pext reckons each, so the test is the same to the
-- last bit, without a table read for every axis (the narrow phase's dearest part where
-- bevelled kubbs touch)
local a11, a12, a13, a21, a22, a23, a31, a32, a33 = 0, 0, 0, 0, 0, 0, 0, 0, 0
local ahx, ahy, ahz, ahyc, ahxc = 0, 0, 0, 0, 0
local b11, b12, b13, b21, b22, b23, b31, b32, b33 = 0, 0, 0, 0, 0, 0, 0, 0, 0
local bhx, bhy, bhz, bhyc, bhxc = 0, 0, 0, 0, 0
local DX, DY, DZ = { 0, 0, 0, 0, 0, 0, 0, 0, 0, 0 }, { 0, 0, 0, 0, 0, 0, 0, 0, 0, 0 }, { 0, 0, 0, 0, 0, 0, 0, 0, 0, 0 }
local function pextAB(lx, ly, lz)
	local a = a11 * lx + a21 * ly + a31 * lz
	local b = a12 * lx + a22 * ly + a32 * lz
	local z = a13 * lx + a23 * ly + a33 * lz
	if a < 0 then a = -a end
	if b < 0 then b = -b end
	if z < 0 then z = -z end
	local e1, e2 = ahx * a + ahyc * b, ahxc * a + ahy * b
	local ea = ahz * z + ((e1 > e2) and e1 or e2)
	a = b11 * lx + b21 * ly + b31 * lz
	b = b12 * lx + b22 * ly + b32 * lz
	z = b13 * lx + b23 * ly + b33 * lz
	if a < 0 then a = -a end
	if b < 0 then b = -b end
	if z < 0 then z = -z end
	e1, e2 = bhx * a + bhyc * b, bhxc * a + bhy * b
	return ea + (bhz * z + ((e1 > e2) and e1 or e2))
end
local function prismAxis(A, B, margin)
	local dx, dy, dz = A.x - B.x, A.y - B.y, A.z - B.z
	a11, a12, a13, a21, a22, a23, a31, a32, a33 = A.r11, A.r12, A.r13, A.r21, A.r22, A.r23, A.r31, A.r32, A.r33
	b11, b12, b13, b21, b22, b23, b31, b32, b33 = B.r11, B.r12, B.r13, B.r21, B.r22, B.r23, B.r31, B.r32, B.r33
	local c = A.bevel
	if c < CEPS then c = CEPS end
	ahx, ahy, ahz = A.hx, A.hy, A.hz
	ahyc, ahxc = ahy - c, ahx - c
	c = B.bevel
	if c < CEPS then c = CEPS end
	bhx, bhy, bhz = B.hx, B.hy, B.hz
	bhyc, bhxc = bhy - c, bhx - c
	DX[1], DY[1], DZ[1] = a11, a21, a31
	DX[2], DY[2], DZ[2] = a12, a22, a32
	DX[3], DY[3], DZ[3] = a13, a23, a33
	DX[4], DY[4], DZ[4] = SQ * (a11 + a12), SQ * (a21 + a22), SQ * (a31 + a32)
	DX[5], DY[5], DZ[5] = SQ * (a11 - a12), SQ * (a21 - a22), SQ * (a31 - a32)
	DX[6], DY[6], DZ[6] = b11, b21, b31
	DX[7], DY[7], DZ[7] = b12, b22, b32
	DX[8], DY[8], DZ[8] = b13, b23, b33
	DX[9], DY[9], DZ[9] = SQ * (b11 + b12), SQ * (b21 + b22), SQ * (b31 + b32)
	DX[10], DY[10], DZ[10] = SQ * (b11 - b12), SQ * (b21 - b22), SQ * (b31 - b32)
	-- the face axes: A's five, then B's
	local best, bw, bk, bs = math.huge, 0, 0, 1
	for q = 1, 10 do
		local lx, ly, lz = DX[q], DY[q], DZ[q]
		local d = dx * lx + dy * ly + dz * lz
		local o = pextAB(lx, ly, lz) - ((d < 0) and -d or d)
		if o <= -margin then return false end
		if q <= 5 then
			if o < best then
				best, bw, bk = o, 1, q
				-- the reference face's outward normal points at the other piece
				bs = (d < 0) and 1 or -1
			end
		elseif o < best - PFACE_TOL then
			best, bw, bk = o, 2, q - 5
			bs = (d > 0) and 1 or -1
		end
	end
	-- the edge axes
	local eb, ei, ej, ex, ey, ez = best - EDGE_TOL, 0, 0, 0, 0, 0
	for i = 1, 5 do
		local ax, ay, az = DX[i], DY[i], DZ[i]
		for j = 1, 5 do
			local bx, by, bz = DX[5 + j], DY[5 + j], DZ[5 + j]
			local lx, ly, lz = ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx
			local l2 = lx * lx + ly * ly + lz * lz
			if l2 > 1e-6 then
				local il = 1 / sqrt(l2)
				lx, ly, lz = lx * il, ly * il, lz * il
				local d = dx * lx + dy * ly + dz * lz
				if d < 0 then lx, ly, lz, d = -lx, -ly, -lz, -d end
				local o = pextAB(lx, ly, lz) - d
				if o <= -margin then return false end
				if o < eb then eb, ei, ej, ex, ey, ez = o, i, j, lx, ly, lz end
			end
		end
	end
	AX_BEST, AX_BW, AX_BK, AX_BS = best, bw, bk, bs
	AX_EB, AX_EI, AX_EJ, AX_EX, AX_EY, AX_EZ = eb, ei, ej, ex, ey, ez
	return true
end

-- (collide.tune.prismSweep) Prism P as it will be at the end of the step if it moves as it
-- moves now (its speed and its turn, the turn exact: Rodrigues' rotation), into G: what
-- prismAxis and pdir and pext read.
local GA = { x = 0, y = 0, z = 0, r11 = 1, r12 = 0, r13 = 0, r21 = 0, r22 = 1, r23 = 0, r31 = 0, r32 = 0, r33 = 1,
	hx = 0, hy = 0, hz = 0, bevel = 0 }
local GB = { x = 0, y = 0, z = 0, r11 = 1, r12 = 0, r13 = 0, r21 = 0, r22 = 1, r23 = 0, r31 = 0, r32 = 0, r33 = 1,
	hx = 0, hy = 0, hz = 0, bevel = 0 }
local function swept(G, P, dt)
	G.x, G.y, G.z = P.x + P.vx * dt, P.y + P.vy * dt, P.z + P.vz * dt
	G.hx, G.hy, G.hz, G.bevel = P.hx, P.hy, P.hz, P.bevel
	local wx, wy, wz = P.wx, P.wy, P.wz
	local w = sqrt(wx * wx + wy * wy + wz * wz)
	local a = w * dt
	if a < 1e-9 then
		G.r11, G.r12, G.r13, G.r21, G.r22, G.r23, G.r31, G.r32, G.r33 =
			P.r11, P.r12, P.r13, P.r21, P.r22, P.r23, P.r31, P.r32, P.r33
		return
	end
	local kx, ky, kz = wx / w, wy / w, wz / w
	local c, s = math.cos(a), math.sin(a)
	local q = 1 - c
	-- each column v of the rotation: v c + (k x v) s + k (k . v)(1 - c)
	local vx, vy, vz = P.r11, P.r21, P.r31
	local kv = kx * vx + ky * vy + kz * vz
	G.r11 = vx * c + (ky * vz - kz * vy) * s + kx * kv * q
	G.r21 = vy * c + (kz * vx - kx * vz) * s + ky * kv * q
	G.r31 = vz * c + (kx * vy - ky * vx) * s + kz * kv * q
	vx, vy, vz = P.r12, P.r22, P.r32
	kv = kx * vx + ky * vy + kz * vz
	G.r12 = vx * c + (ky * vz - kz * vy) * s + kx * kv * q
	G.r22 = vy * c + (kz * vx - kx * vz) * s + ky * kv * q
	G.r32 = vz * c + (kx * vy - ky * vx) * s + kz * kv * q
	vx, vy, vz = P.r13, P.r23, P.r33
	kv = kx * vx + ky * vy + kz * vz
	G.r13 = vx * c + (ky * vz - kz * vy) * s + kx * kv * q
	G.r23 = vy * c + (kz * vx - kx * vz) * s + ky * kv * q
	G.r33 = vz * c + (kx * vy - ky * vx) * s + kz * kv * q
end

-- the clipped polygon's points' features (prismPrism, with world.tune.islands): each point's
-- id, and the label of the edge that leaves it (an incident edge 1 .. 8, or 100 + a side of
-- the reference face it runs along)
local ID1, LB1, ID2, LB2 = {}, {}, {}, {}
local function clipId(lab, side)
	if lab < 100 then return 20 + 10 * side + lab end   -- an incident edge across a side
	local s2 = lab - 100                                -- two sides: the reference face's corner
	if s2 < side then return 200 + 10 * s2 + side end
	return 200 + 10 * side + s2
end

prismPrism = function(A, B, margin)
	if not prismAxis(A, B, margin) then return end
	local best, bw, bk, bs = AX_BEST, AX_BW, AX_BK, AX_BS
	local ei, ej, ex, ey, ez = AX_EI, AX_EJ, AX_EX, AX_EY, AX_EZ
	if collide.tune.prismSweep > 0 and ((ei > 0) and AX_EB or best) < 0 then
		-- (collide.tune.prismSweep) Apart now, so every contact is speculative: the solver
		-- holds the gap along this axis to what it can close in the step, as if the pieces
		-- kept facing each other across it. Where they slide past each other instead, the
		-- axis that parts them changes inside the step, and the held gap stops them short of
		-- where nothing touches (two bevelled kubbs side by side, 2 mm apart: as one moves
		-- along the other, the chamfers at their near corners face each other 7 mm apart, and
		-- the gap held across them stopped a struck kubb dead against a neighbour it would
		-- have passed, the piles' over-felling, docs/notes/physics.md "The real pieces").
		-- So the axis is the one that parts them at the end of the step, as they move now,
		-- and the contacts are made on it as the pieces stand now; apart by the margin at the
		-- end: nothing. Both still meeting at the end: the axis stands.
		local dt = collide.dt
		swept(GA, A, dt)
		swept(GB, B, dt)
		if not prismAxis(GA, GB, margin) then return end
		local endEdge = AX_EI > 0
		if ((endEdge and AX_EB) or AX_BEST) < 0 and (AX_EI ~= ei or AX_EJ ~= ej
			or (not endEdge and (AX_BW ~= bw or AX_BK ~= bk))) then
			local dx, dy, dz = A.x - B.x, A.y - B.y, A.z - B.z
			if endEdge then
				ei, ej = AX_EI, AX_EJ
				local ax, ay, az = pdir(A, ei)
				local bx, by, bz = pdir(B, ej)
				local lx, ly, lz = ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx
				local l2 = lx * lx + ly * ly + lz * lz
				if l2 <= 1e-12 then return end
				local il = 1 / sqrt(l2)
				lx, ly, lz = lx * il, ly * il, lz * il
				local d = dx * lx + dy * ly + dz * lz
				if d < 0 then lx, ly, lz, d = -lx, -ly, -lz, -d end
				if pext(A, lx, ly, lz) + pext(B, lx, ly, lz) - d <= -margin then return end
				ex, ey, ez = lx, ly, lz
			else
				ei, bw, bk = 0, AX_BW, AX_BK
				local P = (bw == 1) and A or B
				local lx, ly, lz = pdir(P, bk)
				local d = dx * lx + dy * ly + dz * lz
				if pext(A, lx, ly, lz) + pext(B, lx, ly, lz) - ((d < 0) and -d or d) <= -margin then return end
				if bw == 1 then bs = (d < 0) and 1 or -1 else bs = (d > 0) and 1 or -1 end
			end
		end
	end
	if ei > 0 then
		-- edge on edge: A's edge nearest B (along -L), B's nearest A (along +L); L from B to A
		local pax, pay, paz, ha = suppEdge(A, ei, -ex, -ey, -ez)
		local pbx, pby, pbz, hb = suppEdge(B, ej, ex, ey, ez)
		local dax, day, daz = pdir(A, ei)
		local dbx, dby, dbz = pdir(B, ej)
		local rx, ry, rz = pax - pbx, pay - pby, paz - pbz
		local b = dax * dbx + day * dby + daz * dbz
		local c = dax * rx + day * ry + daz * rz
		local f = dbx * rx + dby * ry + dbz * rz
		local den = 1 - b * b
		local s = (den > 1e-12) and ((b * f - c) / den) or 0
		if s < -ha then s = -ha elseif s > ha then s = ha end
		local t = f + s * b
		if t < -hb then t = -hb elseif t > hb then t = hb end
		s = t * b - c
		if s < -ha then s = -ha elseif s > ha then s = ha end
		local px, py, pz = pax + dax * s, pay + day * s, paz + daz * s
		local sep = (px - pbx - dbx * t) * ex + (py - pby - dby * t) * ey + (pz - pbz - dbz * t) * ez
		FEAT = 400 + 5 * ei + ej
		if sep < margin then add(A, B, px, py, pz, ex, ey, ez, sep, 0) end
		return
	end
	-- a face: R's face along its direction bk, I the other piece
	local R, I = A, B
	if bw == 2 then R, I = B, A end
	local nx, ny, nz = pdir(R, bk)
	nx, ny, nz = bs * nx, bs * ny, bs * nz
	local nr = refFace(R, bk, bs)
	local ni = incFace(I, nx, ny, nz)
	-- (features) which faces meet: the reference face of R and the incident face of I
	local fbase = 10000 + ((2 * bk + ((bs > 0) and 1 or 0)) * 16 + INCF + 2) * 1000
	-- the plane of the reference face
	local plane = RFX[1] * nx + RFY[1] * ny + RFZ[1] * nz
	local cx, cy, cz = 0, 0, 0
	for v = 1, nr do cx, cy, cz = cx + RFX[v], cy + RFY[v], cz + RFZ[v] end
	cx, cy, cz = cx / nr, cy / nr, cz / nr
	-- clip the incident face by each side of the reference face
	local inX, inY, inZ, outX, outY, outZ = P1X, P1Y, P1Z, P2X, P2Y, P2Z
	local inI, inL, outI, outL = ID1, LB1, ID2, LB2
	local n = ni
	for q = 1, n do inI[q], inL[q] = q, q end
	for v = 1, nr do
		local w = v % nr + 1
		local ux, uy, uz = RFX[w] - RFX[v], RFY[w] - RFY[v], RFZ[w] - RFZ[v]
		-- the side's outward normal: across the edge in the face's plane, away from its centre
		local mx, my, mz = uy * nz - uz * ny, uz * nx - ux * nz, ux * ny - uy * nx
		if (cx - RFX[v]) * mx + (cy - RFY[v]) * my + (cz - RFZ[v]) * mz > 0 then mx, my, mz = -mx, -my, -mz end
		local off = RFX[v] * mx + RFY[v] * my + RFZ[v] * mz
		local m = 0
		for q = 1, n do
			local r = q % n + 1
			local da = inX[q] * mx + inY[q] * my + inZ[q] * mz - off
			local db = inX[r] * mx + inY[r] * my + inZ[r] * mz - off
			if da <= 0 then
				m = m + 1
				outX[m], outY[m], outZ[m] = inX[q], inY[q], inZ[q]
				outI[m], outL[m] = inI[q], inL[q]
			end
			if (da < 0 and db > 0) or (da > 0 and db < 0) then
				local t = da / (da - db)
				m = m + 1
				outX[m], outY[m], outZ[m] = inX[q] + t * (inX[r] - inX[q]), inY[q] + t * (inY[r] - inY[q]), inZ[q] + t * (inZ[r] - inZ[q])
				-- leaving the side: the polygon runs on along it; entering: along the edge
				outI[m], outL[m] = clipId(inL[q], v), (da < 0) and (100 + v) or inL[q]
			end
		end
		inX, inY, inZ, outX, outY, outZ = outX, outY, outZ, inX, inY, inZ
		inI, inL, outI, outL = outI, outL, inI, inL
		n = m
		if n == 0 then return end
	end
	for q = 1, n do
		-- (a vertex on a side of the reference face comes out twice: once is enough)
		local r = (q == 1) and n or (q - 1)
		local ddx, ddy, ddz = inX[q] - inX[r], inY[q] - inY[r], inZ[q] - inZ[r]
		if n == 1 or ddx * ddx + ddy * ddy + ddz * ddz > 1e-12 then
			local sep = inX[q] * nx + inY[q] * ny + inZ[q] * nz - plane
			FEAT = fbase + inI[q]
			if sep < margin then add(I, R, inX[q], inY[q], inZ[q], nx, ny, nz, sep, 0) end
		end
	end
end
collide.prismPrism = prismPrism

-- A bevelled box against the ground: its sixteen vertices below the margin.
groundPrism = function(b, margin)
	ring(b)
	local hz = b.hz
	local r31, r32, r33 = b.r31, b.r32, b.r33
	local i = C.n
	for e = 0, 1 do
		local z = (e == 0) and -hz or hz
		for v = 1, 8 do
			local x, y = RLX[v], RLY[v]
			local pz = b.z + r31 * x + r32 * y + r33 * z
			if pz < margin then
				i = i + 1
				cA[i], cB[i], cSlot[i] = b, false, e * 8 + v
				cPx[i] = b.x + b.r11 * x + b.r12 * y + b.r13 * z
				cPy[i] = b.y + b.r21 * x + b.r22 * y + b.r23 * z
				cPz[i] = pz
				cNx[i], cNy[i], cNz[i] = 0, 0, 1
				cSep[i] = pz
			end
		end
	end
	C.n = i
end
collide.groundPrism = groundPrism

-- How a baton meets a kubb or the king: the box's edges and corners rounded
-- to this radius (m). The box is met as one of half sides less this, swept
-- by a ball of this radius, so a baton that catches an edge gets a normal
-- between the two faces instead of the top face's straight up (Tyler's play
-- test, 2026-11-15: a baton clipping a kubb's top edge pressed it down
-- instead of tipping it, and seemed to pass through it). Wood is never a
-- knife edge; boxes still meet the ground and each other square.
collide.tune = {
	batonRound = tw.piece.legacy.hitRadius,
	-- 1 (built switched off; tune/faithful.lua): two prisms apart now (bevelled kubbs, the
	-- king) are met on the axis that parts them at the end of the step (prismPrism), so a
	-- piece sliding past a neighbour is not held at their near chamfers' gap
	-- (docs/notes/physics.md "The real pieces")
	prismSweep = 0,
}
local ROUND = collide.tune
-- the step the narrow phase is made for (s): core/world sets it before each run of the
-- pairs (prismSweep moves the pieces on by it)
collide.dt = 1 / 240
-- a stretch's end this close to the closest point (as a share of the
-- segment) adds no contact of its own
local CLIP_GAP <const> = 0.04
-- the closest point is kept between both ends only when this much deeper than either (m)
local CLIP_TOL_IN <const> = 0.0002

-- Sphere (center c, radius r) belonging to capsule A against box B
-- (pointBox written out), B's edges rounded by ROUND.batonRound (not for a
-- stake). The contact point is on the sphere, as before. The normal in B's
-- frame is left in SNX, SNY, SNZ (capsuleBox clips with it).
local SNX, SNY, SNZ = 0, 0, 0
local function sphereBox(A, B, cx, cy, cz, r, margin)
	if B.sideRadius then
		local x,y,z = cx-B.x, cy-B.y, cz-B.z
		local d
		d,SNX,SNY,SNZ = tw.piece.distance(B, B.r11*x+B.r21*y+B.r31*z,
			B.r12*x+B.r22*y+B.r32*z, B.r13*x+B.r23*y+B.r33*z)
		if d-r >= margin then return false end
		local nx = B.r11*SNX+B.r12*SNY+B.r13*SNZ
		local ny = B.r21*SNX+B.r22*SNY+B.r23*SNZ
		local nz = B.r31*SNX+B.r32*SNY+B.r33*SNZ
		add(A,B,cx-r*nx,cy-r*ny,cz-r*nz,nx,ny,nz,d-r,0)
		return true
	end
	local Bx, By, Bz = B.x, B.y, B.z
	local dx, dy, dz = cx - Bx, cy - By, cz - Bz
	local r11, r12, r13, r21, r22, r23, r31, r32, r33 =
		B.r11, B.r12, B.r13, B.r21, B.r22, B.r23, B.r31, B.r32, B.r33
	local lx = r11 * dx + r21 * dy + r31 * dz
	local ly = r12 * dx + r22 * dy + r32 * dz
	local lz = r13 * dx + r23 * dy + r33 * dz
	-- (a stake is a capsule too: it meets boxes square, so a wall of drilled
	-- kubbs against it is as measured)
	local br = ROUND.batonRound
	if A.static then br = 0 end
	local hx, hy, hz = B.hx - br, B.hy - br, B.hz - br
	local qx = lx > hx and hx or (lx < -hx and -hx or lx)
	local qy = ly > hy and hy or (ly < -hy and -hy or ly)
	local qz = lz > hz and hz or (lz < -hz and -hz or lz)
	local ex, ey, ez = lx - qx, ly - qy, lz - qz
	local d2 = ex * ex + ey * ey + ez * ez
	local lnx, lny, lnz, d
	if d2 > 1e-14 then
		d = sqrt(d2)
		lnx, lny, lnz = ex / d, ey / d, ez / d
	else
		local alx, aly, alz = lx, ly, lz
		if alx < 0 then alx = -alx end
		if aly < 0 then aly = -aly end
		if alz < 0 then alz = -alz end
		local px_, py_, pz_ = hx - alx, hy - aly, hz - alz
		if px_ <= py_ and px_ <= pz_ then
			lnx, lny, lnz, d = (lx >= 0) and 1 or -1, 0, 0, -px_
		elseif py_ <= pz_ then
			lnx, lny, lnz, d = 0, (ly >= 0) and 1 or -1, 0, -py_
		else
			lnx, lny, lnz, d = 0, 0, (lz >= 0) and 1 or -1, -pz_
		end
	end
	local sep = d - r - br
	SNX, SNY, SNZ = lnx, lny, lnz
	if sep < margin then
		local nx = r11 * lnx + r12 * lny + r13 * lnz
		local ny = r21 * lnx + r22 * lny + r23 * lnz
		local nz = r31 * lnx + r32 * lny + r33 * lnz
		local i = C.n + 1
		C.n = i
		cA[i], cB[i], cSlot[i] = A, B, 0
		cFeat[i] = FEAT
		cPx[i], cPy[i], cPz[i] = cx - nx * r, cy - ny * r, cz - nz * r
		cNx[i], cNy[i], cNz[i] = nx, ny, nz
		cSep[i] = sep
		return true
	end
	return false
end

-- The contact just added (the last) and the one at mid are the same contact: keep the
-- deeper in mid's slot and drop the last (capsuleBox). No tables.
local function keepDeeper(mid)
	local j = C.n
	if cSep[j] < cSep[mid] then
		cA[mid], cB[mid], cSlot[mid] = cA[j], cB[j], cSlot[j]
		cFeat[mid] = cFeat[j]
		cPx[mid], cPy[mid], cPz[mid] = cPx[j], cPy[j], cPz[j]
		cNx[mid], cNy[mid], cNz[mid] = cNx[j], cNy[j], cNz[j]
		cSep[mid] = cSep[j]
	end
	C.n = j - 1
end

-- On a rounded lip the shaft may run almost parallel to a face but
-- stay outside its inset box for the entire length. An intersection
-- with that slab beyond the end of the shaft cannot clip the span.
local function crossesSlab(p, u, half)
	return (p <= half or p+u <= half) and (p >= -half or p+u >= -half)
end

-- Capsule A against box B: the closest points of the segment and the box,
-- then the stretch of the segment that lies along the same feature of the
-- box (its face or edge) is clipped to that feature's extent, and each end
-- of the stretch is a contact too (Physics fuzz, 2026-11-16: with one point
-- a baton lying along a kubb's face or edge turned about it and sank in,
-- up to 66 mm). A feature is the box's axes the normal does not lean
-- along: a face extends along two of them, an edge along one, a corner
-- along none, so for a corner the stretch is the whole segment and its ends
-- are the baton's end spheres, as before.
local capsuleRim
local INCORE = false   -- capsuleRim is running the capsule's own contacts (no tables, no extra call when off)
function collide.capsuleBox(A, B, margin)
	if (A.rim or 0) > 0 and not INCORE then return capsuleRim(A, B, margin) end
	local hl, r = A.hl, A.r
	-- The straight shaft runs to the rim centres, beyond the ends of
	-- the inner capsule. capsuleRim removes the temporary spherical caps.
	if INCORE and B.sideRadius then hl = A.ec end
	local ax, ay, az = A.r13 * hl, A.r23 * hl, A.r33 * hl
	local x1, y1, z1 = A.x - ax, A.y - ay, A.z - az
	local x2, y2, z2 = A.x + ax, A.y + ay, A.z + az
	-- the segment in B's local frame
	local r11, r12, r13, r21, r22, r23, r31, r32, r33 =
		B.r11, B.r12, B.r13, B.r21, B.r22, B.r23, B.r31, B.r32, B.r33
	local dx, dy, dz = x1 - B.x, y1 - B.y, z1 - B.z
	local p1x = r11 * dx + r21 * dy + r31 * dz
	local p1y = r12 * dx + r22 * dy + r32 * dz
	local p1z = r13 * dx + r23 * dy + r33 * dz
	dx, dy, dz = x2 - B.x, y2 - B.y, z2 - B.z
	local ux = r11 * dx + r21 * dy + r31 * dz - p1x
	local uy = r12 * dx + r22 * dy + r32 * dz - p1y
	local uz = r13 * dx + r23 * dy + r33 * dz - p1z
	local uu = ux * ux + uy * uy + uz * uz
	-- the box as sphereBox meets it: its half sides less the rounding
	local br = ROUND.batonRound
	if A.static then br = 0 end
	local hx, hy, hz = B.hx - br, B.hy - br, B.hz - br
	local t
	if B.sideRadius then
		hx,hy,hz = B.hx-B.sideRadius, B.hy-B.sideRadius, B.hz-B.endRadius
		t = tw.piece.nearest(B,p1x,p1y,p1z,ux,uy,uz,0,1)
	else
		-- closest points by alternating projection (segment <-> box), starting
		-- from the segment point nearest the box center
		t = -(p1x * ux + p1y * uy + p1z * uz) / uu
		if t < 0 then t = 0 elseif t > 1 then t = 1 end
		for _ = 1, 6 do
			local sx, sy, sz = p1x + ux * t, p1y + uy * t, p1z + uz * t
			local qx = sx > hx and hx or (sx < -hx and -hx or sx)
			local qy = sy > hy and hy or (sy < -hy and -hy or sy)
			local qz = sz > hz and hz or (sz < -hz and -hz or sz)
			local nt = ((qx - p1x) * ux + (qy - p1y) * uy + (qz - p1z) * uz) / uu
			if nt < 0 then nt = 0 elseif nt > 1 then nt = 1 end
			local dt_ = nt - t
			if dt_ < 1e-4 and dt_ > -1e-4 then t = nt break end
			t = nt
		end
		-- the projection creeps when the baton lies nearly parallel to the box,
		-- so an end can be nearer than where it stopped: take the nearest of
		-- the three (Codex on PR #139: an end 2.3 mm into the king's rounded
		-- edge, the projected point 5.9 mm clear)
		local sx, sy, sz = p1x + ux * t, p1y + uy * t, p1z + uz * t
		local qx = sx > hx and hx or (sx < -hx and -hx or sx)
		local qy = sy > hy and hy or (sy < -hy and -hy or sy)
		local qz = sz > hz and hz or (sz < -hz and -hz or sz)
		local best = (sx - qx) * (sx - qx) + (sy - qy) * (sy - qy) + (sz - qz) * (sz - qz)
		if t > 0 then
			qx = p1x > hx and hx or (p1x < -hx and -hx or p1x)
			qy = p1y > hy and hy or (p1y < -hy and -hy or p1y)
			qz = p1z > hz and hz or (p1z < -hz and -hz or p1z)
			local d2 = (p1x - qx) * (p1x - qx) + (p1y - qy) * (p1y - qy) + (p1z - qz) * (p1z - qz)
			if d2 < best then best, t = d2, 0 end
		end
		if t < 1 then
			sx, sy, sz = p1x + ux, p1y + uy, p1z + uz
			qx = sx > hx and hx or (sx < -hx and -hx or sx)
			qy = sy > hy and hy or (sy < -hy and -hy or sy)
			qz = sz > hz and hz or (sz < -hz and -hz or sz)
			if (sx - qx) * (sx - qx) + (sy - qy) * (sy - qy) + (sz - qz) * (sz - qz) < best then t = 1 end
		end
	end
	-- the closest pair as the projection found it. Its miss is not the pair's: the
	-- projection can stop on a point just over the margin while the stretch's end at
	-- the feature's edge is inside (1.0: a kubb lying on a long edge against a sleeping
	-- baton lost that contact one step in four, 0.56 mm in, and the step without it reset
	-- its sleep, the Gym gate's unsettled throw at 20:332), so the stretch's ends are
	-- tried either way
	FEAT = 1   -- the closest point; the stretch's ends 2 (lo) and 3 (hi)
	local hitMid = sphereBox(A, B, x1 + 2 * ax * t, y1 + 2 * ay * t, z1 + 2 * az * t, r, margin)
	local mid = C.n
	-- the stretch [lo, hi] of the segment within the feature's extent
	-- A nearly parallel shaft reaches its minimum just onto a rounded lip.
	-- Project each core span onto the local normal. If the whole span
	-- fits within the remaining contact depth, also try the far support.
	-- The endpoint still has to pass sphereBox with the original margin.
	local span = B.sideRadius and hitMid and (margin - cSep[mid])
	local lo, hi = 0, 1
	if SNX == 0 or (span and 2 * hx * abs(SNX) <= span and crossesSlab(p1x,ux,hx)) then
		local e = hx
		if ux > 1e-12 or ux < -1e-12 then
			local ta, tb = (-e - p1x) / ux, (e - p1x) / ux
			if ta > tb then ta, tb = tb, ta end
			if ta > lo then lo = ta end
			if tb < hi then hi = tb end
		end
	end
	if SNY == 0 or (span and 2 * hy * abs(SNY) <= span and crossesSlab(p1y,uy,hy)) then
		local e = hy
		if uy > 1e-12 or uy < -1e-12 then
			local ta, tb = (-e - p1y) / uy, (e - p1y) / uy
			if ta > tb then ta, tb = tb, ta end
			if ta > lo then lo = ta end
			if tb < hi then hi = tb end
		end
	end
	if SNZ == 0 or (span and 2 * hz * abs(SNZ) <= span and crossesSlab(p1z,uz,hz)) then
		local e = hz
		if uz > 1e-12 or uz < -1e-12 then
			local ta, tb = (-e - p1z) / uz, (e - p1z) / uz
			if ta > tb then ta, tb = tb, ta end
			if ta > lo then lo = ta end
			if tb < hi then hi = tb end
		end
	end
	-- each end of the stretch that is not the closest point already. An end within
	-- CLIP_GAP of it is the same contact, so the two are one: the deeper of them (1.0;
	-- the projection can stop short of the end, and a kubb on a long edge against a
	-- sleeping baton had its load-bearing end, 1.7 mm deeper than the projected point,
	-- dropped and kept by turns as the stretch's end crossed t - CLIP_GAP, the Gym gate's
	-- unsettled throw at 22:400 of seed 5). With no closest contact every end is tried
	local ends = 0
	FEAT = 2
	if lo < t then
		if lo < t - CLIP_GAP or not hitMid then
			if sphereBox(A, B, x1 + 2 * ax * lo, y1 + 2 * ay * lo, z1 + 2 * az * lo, r, margin) then ends = ends + 1 end
		elseif sphereBox(A, B, x1 + 2 * ax * lo, y1 + 2 * ay * lo, z1 + 2 * az * lo, r, margin) then
			keepDeeper(mid)
		end
	end
	FEAT = 3
	if hi > t then
		if hi > t + CLIP_GAP or not hitMid then
			if sphereBox(A, B, x1 + 2 * ax * hi, y1 + 2 * ay * hi, z1 + 2 * az * hi, r, margin) then ends = ends + 1 end
		elseif sphereBox(A, B, x1 + 2 * ax * hi, y1 + 2 * ay * hi, z1 + 2 * az * hi, r, margin) then
			keepDeeper(mid)
		end
	end
	-- (0.18) both ends met: the stretch is a line contact, and its two ends carry it.
	-- The closest point between them adds nothing a rigid line contact needs (it is
	-- a mix of the two ends) but the sequential solver met it first and held the blow
	-- there: a baton upright against a kubb's back face pushed it at 7.5 cm up
	-- (the closest point to the box's centre) and 14, its blow 10.9 cm up the face
	-- where the line from 4.5 to 14 cm puts it at 11.7 as MuJoCo does, and the kubb
	-- left with a tenth less speed and turn (docs/notes/physics.md "The baton's blow").
	-- Kept when it is deeper than both ends by more than CLIP_TOL_IN (a stretch over a
	-- rounded edge, not flat), so nothing sinks where the ends stand clear.
	if ends == 2 and hitMid then
		local j = C.n
		local s1, s2, sm = cSep[j - 1], cSep[j], cSep[mid]
		if s2 < s1 then s1 = s2 end
		if sm >= s1 - CLIP_TOL_IN then
			cA[mid], cB[mid], cSlot[mid] = cA[j], cB[j], cSlot[j]
			cFeat[mid] = cFeat[j]
			cPx[mid], cPy[mid], cPz[mid] = cPx[j], cPy[j], cPz[j]
			cNx[mid], cNy[mid], cNz[mid] = cNx[j], cNy[j], cNz[j]
			cSep[mid] = cSep[j]
			C.n = j - 1
		end
	end
	return hitMid or ends > 0
end

-- Capsule A against capsule B: closest points of two segments (Ericson,
-- Real-Time Collision Detection 5.1.9).
local capsuleCapsuleRim
function collide.capsuleCapsule(A, B, margin)
	if (A.rim or 0) > 0 or (B.rim or 0) > 0 then return capsuleCapsuleRim(A, B, margin) end
	local ax, ay, az = A.r13 * A.hl, A.r23 * A.hl, A.r33 * A.hl
	local bx, by, bz = B.r13 * B.hl, B.r23 * B.hl, B.r33 * B.hl
	local p1x, p1y, p1z = A.x - ax, A.y - ay, A.z - az
	local p2x, p2y, p2z = B.x - bx, B.y - by, B.z - bz
	local d1x, d1y, d1z = 2 * ax, 2 * ay, 2 * az
	local d2x, d2y, d2z = 2 * bx, 2 * by, 2 * bz
	local rx, ry, rz = p1x - p2x, p1y - p2y, p1z - p2z
	local a = d1x * d1x + d1y * d1y + d1z * d1z
	local e = d2x * d2x + d2y * d2y + d2z * d2z
	local f = d2x * rx + d2y * ry + d2z * rz
	local c = d1x * rx + d1y * ry + d1z * rz
	local b = d1x * d2x + d1y * d2y + d1z * d2z
	local den = a * e - b * b
	local s = 0
	if den > 1e-12 then
		s = (b * f - c * e) / den
		if s < 0 then s = 0 elseif s > 1 then s = 1 end
	end
	local t = (b * s + f) / e
	if t < 0 then
		t = 0
		s = -c / a
		if s < 0 then s = 0 elseif s > 1 then s = 1 end
	elseif t > 1 then
		t = 1
		s = (b - c) / a
		if s < 0 then s = 0 elseif s > 1 then s = 1 end
	end
	local cax, cay, caz = p1x + d1x * s, p1y + d1y * s, p1z + d1z * s
	local cbx, cby, cbz = p2x + d2x * t, p2y + d2y * t, p2z + d2z * t
	local nx, ny, nz = cax - cbx, cay - cby, caz - cbz
	local d = sqrt(nx * nx + ny * ny + nz * nz)
	if d < 1e-9 then
		nx, ny, nz, d = 0, 0, 1, 0
	else
		nx, ny, nz = nx / d, ny / d, nz / d
	end
	local sep = d - A.r - B.r
	if sep < margin then
		FEAT = 1
		add(A, B, cax - nx * A.r, cay - ny * A.r, caz - nz * A.r, nx, ny, nz, sep, 0)
		return true
	end
	return false
end

-- ---------------------------------------------------------------------------
-- A baton's real end (body.tune.batonEnd, 1.5.0, built switched off): a flat face with
-- a rounded rim (owner-2026-11-28#s2, #s3), not a capsule's dome. The end is the circle
-- of radius rc = r - rim at ec = hl + r - rim from the centre, swept by a ball of radius
-- rim (b.rim, b.rc, b.ec; core/body). Its flat face is at hl + r, the capsule's tip, so
-- the baton is as long as before and the dome lies inside it.
--
-- How it is met (the cheapest faithful narrow phase in pure Lua; docs/notes/physics.md
-- "The real pieces"): the side is the capsule's, as before, and a contact the capsule
-- makes on a dome's cap (its normal leaning more than CAP_SIN out along the axis) is
-- dropped. Each end near the other piece is met at four points of its rim, each a ball
-- of radius rim: the point turned most against the other piece (the end's centre's own
-- closest normal, taken across the end), the point opposite and the two between. A
-- level end-on baton on a face is met at four points at one depth, a face against a
-- face; tipped, the leading point of the rim leads, exactly. The approximations:
--   - the rim between the four points is not met: a box's edge or corner can sink into
--     the rim between two of them by at most rc (1 - cos 45) sin(tip), 1.5 mm at a tip
--     of 30 degrees (none face on, none at the leading point)
--   - the side from the dome's equator (hl) to the rim (ec) is the dome where the cap
--     test keeps it and the rim's ball beyond: a box's edge across that band can sit up
--     to 1.3 mm inside the side
--   - against a baton, the other baton is its capsule: an end met end on meets the other's
--     dome, up to rim + (r - sqrt(r^2 - rc^2)) short of its face (rare: batons end to end)
-- No tables; at most five closest-point tests an end, and only for an end within reach.
local CAP_SIN <const> = 0.35   -- sin 20.5 degrees: a dome contact past this is on its cap
local ACROSS <const> = 0.087   -- sin 5 degrees: an end met within this of face on uses the baton's own frame
-- the other three rim points are met only within RIM_SPAN rc of the leading one's gap: the
-- point opposite is 2 rc sin(tip) further, so an end tipped up to 20 degrees off face on
-- keeps all four, and one tipped further keeps its leading point (fewer contacts to solve)
local RIM_SPAN <const> = 0.7
-- the slot of a rim end's contacts with another piece: the end at -u and at +u. core/world
-- solves the contacts of one end that share a normal as one manifold (a face on a face)
local RIM_SLOT1 <const>, RIM_SLOT2 <const> = 11, 12
-- the rim's points round the end, point k at the angle 2 pi k / n from d toward e (b.rimN:
-- body.tune.rimPoints); the quarters exact, so 4 points are d, e, -d, -e
local RIMC, RIMS = { [4] = { 1, 0, -1, 0 }, [8] = {} }, { [4] = { 0, 1, 0, -1 }, [8] = {} }
for k = 0, 7 do
	local c, s = math.cos(k * math.pi / 4), math.sin(k * math.pi / 4)
	if k % 2 == 0 then c, s = RIMC[4][k // 2 + 1], RIMS[4][k // 2 + 1] end
	RIMC[8][k + 1], RIMS[8][k + 1] = c, s
end
collide.RIM_SLOT1, collide.RIM_SLOT2 = RIM_SLOT1, RIM_SLOT2

-- Sample the rim from d, most opposed to the contact normal, and e = u x d.
-- The circular end has no preferred roll. Even at a shallow angle, its
-- support toward the other surface must be among the points tested.
local function rimDirs(b, ux, uy, uz, nx, ny, nz, box)
	local k = nx * ux + ny * uy + nz * uz
	local dx, dy, dz = k * ux - nx, k * uy - ny, k * uz - nz
	local l2 = dx * dx + dy * dy + dz * dz
	if tw.body.tune.rounded > 0 then
		-- Exactly end on, the projection has no direction. Take the
		-- horizontal tangent, or project pitch X for a vertical baton.
		if l2 < 1e-18 then
			if box and box.sideRadius then
				-- A square hit has a whole circle of equally deep points.
				-- Use the struck face to orient the ring. Rolling both
				-- bodies together must leave the same supports in play.
				local x,y,z = box.r11,box.r21,box.r31
				k = x*ux+y*uy+z*uz
				if abs(k)>0.9 then
					x,y,z = box.r12,box.r22,box.r32
					k = x*ux+y*uy+z*uz
				end
				dx,dy,dz = x-k*ux,y-k*uy,z-k*uz
			elseif abs(uz) < 0.9 then
				dx, dy, dz = uy, -ux, 0
			else
				dx, dy, dz = 1 - ux * ux, -ux * uy, -ux * uz
			end
			l2 = dx * dx + dy * dy + dz * dz
		end
	elseif l2 < ACROSS * ACROSS then
		-- Original profile uses the baton's own X within five degrees.
		local fx, fy, fz = b.r11, b.r21, b.r31
		k = fx * ux + fy * uy + fz * uz
		dx, dy, dz = fx - k * ux, fy - k * uy, fz - k * uz
		l2 = dx * dx + dy * dy + dz * dz
		if l2 < 1e-6 then
			fx, fy, fz = b.r12, b.r22, b.r32
			k = fx * ux + fy * uy + fz * uz
			dx, dy, dz = fx - k * ux, fy - k * uy, fz - k * uz
			l2 = dx * dx + dy * dy + dz * dz
		end
	end
	local il = 1 / sqrt(l2)
	dx, dy, dz = dx * il, dy * il, dz * il
	return dx, dy, dz, uy * dz - uz * dy, uz * dx - ux * dz, ux * dy - uy * dx
end
collide.rimDirs = rimDirs

-- The lowest direction d can turn through half a circle as a baton rocks
-- across vertical. Keep the previous d's ground slot on the nearest new
-- sample. Both ends share this basis. Only the world advances the history.
local halfSector = { [4] = math.cos(math.pi/4), [8] = math.cos(math.pi/8) }
local function rimShift(b, dx, dy, dz, ex, ey, ez)
	local x, y, z = b.rimDX, b.rimDY, b.rimDZ
	if not x then return 0 end
	local n, shift = b.rimN, b.rimShift
	local d = x*dx + y*dy + z*dz
	if d >= halfSector[n] then return shift end
	local e = x*ex + y*ey + z*ez
	local rc, rs = RIMC[n], RIMS[n]
	local best, nearest = d, 0
	for k = 1, n-1 do
		local dot = d*rc[k+1] + e*rs[k+1]
		if dot > best then best, nearest = dot, k end
	end
	return (shift - nearest) % n
end

-- Ground slots at -u are 1 and 3..N+1, at +u 2 and N+2..2N.
-- Only the labels move. Test the exact lowest point first as before.
groundRim = function(b, margin, track)
	local ux, uy, uz = b.r13, b.r23, b.r33
	local ec, rc, rho = b.ec, b.rc, b.rim
	local q = 1 - uz * uz
	if q < 0 then q = 0 end
	q = sqrt(q)
	-- the lowest point of either rim is rc q below its circle's centre, less rho
	local zc, dzc = b.z, ec * uz
	if dzc < 0 then dzc = -dzc end
	if zc - dzc - rc * q - rho >= margin then
		if track and b.rimDX then b.rimDX, b.rimDY, b.rimDZ, b.rimShift = nil, nil, nil, nil end
		return
	end
	-- d: straight down across the end, (uz u - z) / q
	local dx, dy, dz, ex, ey, ez = rimDirs(b, ux, uy, uz, 0, 0, 1)
	local N = b.rimN
	local RC, RS = RIMC[N], RIMS[N]
	local shift = 0
	if track and tw.body.tune.rounded > 0 then
		shift = rimShift(b, dx, dy, dz, ex, ey, ez)
		b.rimDX, b.rimDY, b.rimDZ, b.rimShift = dx, dy, dz, shift
	end
	local i = C.n
	for a = -1, 1, 2 do
		local cx, cy, cz = b.x + a * ec * ux, b.y + a * ec * uy, b.z + a * ec * uz
		if cz - rc * q - rho < margin then
			local s0, s1 = (a < 0) and 1 or 2, (a < 0) and 2 or (N + 1)
			local m2 = margin
			for k = 0, N - 1 do
				local c, s = RC[k + 1], RS[k + 1]
				local px, py, pz = c * dx + s * ex, c * dy + s * ey, c * dz + s * ez
				local z = cz + rc * pz - rho
				if k == 0 then
					m2 = z + RIM_SPAN * rc
					if m2 > margin then m2 = margin end
				end
				if z < m2 then
					i = i + 1
					local slot = shift == 0 and k or (k + shift) % N
					cA[i], cB[i], cSlot[i] = b, false, (slot == 0) and s0 or (s1 + slot)
					cPx[i], cPy[i], cPz[i] = cx + rc * px, cy + rc * py, z
					cNx[i], cNy[i], cNz[i] = 0, 0, 1
					cSep[i] = z
				end
			end
		end
	end
	C.n = i
end

-- The gap of a ball (centre c, radius r) to box B rounded by the baton's batonRound: sphereBox's
-- arithmetic, nothing added.
local function ballGap(B, cx, cy, cz, r)
	if B.shape == 2 then return tw.piece.rodDistance(B,cx,cy,cz)-r end
	local dx, dy, dz = cx - B.x, cy - B.y, cz - B.z
	local lx = B.r11 * dx + B.r21 * dy + B.r31 * dz
	local ly = B.r12 * dx + B.r22 * dy + B.r32 * dz
	local lz = B.r13 * dx + B.r23 * dy + B.r33 * dz
	if B.sideRadius then return tw.piece.distance(B,lx,ly,lz)-r end
	local br = ROUND.batonRound
	local hx, hy, hz = B.hx - br, B.hy - br, B.hz - br
	local qx = lx > hx and hx or (lx < -hx and -hx or lx)
	local qy = ly > hy and hy or (ly < -hy and -hy or ly)
	local qz = lz > hz and hz or (lz < -hz and -hz or lz)
	local ex, ey, ez = lx - qx, ly - qy, lz - qz
	local d2 = ex * ex + ey * ey + ez * ez
	if d2 > 1e-14 then return sqrt(d2) - r - br end
	local px_, py_, pz_ = hx - abs(lx), hy - abs(ly), hz - abs(lz)
	local m = px_
	if py_ < m then m = py_ end
	if pz_ < m then m = pz_ end
	return -m - r - br
end

-- (body.tune.rimExact) The rim's deepest point against box B: the end's circle (centre e,
-- axis u, radius rc, d and f across it) sampled at eight points, then the angle refined by
-- a golden-section search over the sample's neighbours (to about 0.05 degrees). Returns the
-- ring's directions turned so that d points at it.
local GOLD <const> = 0.6180339887498949
local function gapAt(B, t, ex, ey, ez, rc, rho, dx, dy, dz, fx, fy, fz)
	local c, s = math.cos(t), math.sin(t)
	return ballGap(B, ex + rc * (c * dx + s * fx), ey + rc * (c * dy + s * fy), ez + rc * (c * dz + s * fz), rho)
end
local function refineRim(B,lo,hi,ex,ey,ez,rc,rho,dx,dy,dz,fx,fy,fz)
	local t1, t2 = hi - GOLD * (hi - lo), lo + GOLD * (hi - lo)
	local g1 = gapAt(B, t1, ex, ey, ez, rc, rho, dx, dy, dz, fx, fy, fz)
	local g2 = gapAt(B, t2, ex, ey, ez, rc, rho, dx, dy, dz, fx, fy, fz)
	for _ = 1, 16 do
		if g1 < g2 then
			hi, t2, g2 = t2, t1, g1
			t1 = hi - GOLD * (hi - lo)
			g1 = gapAt(B, t1, ex, ey, ez, rc, rho, dx, dy, dz, fx, fy, fz)
		else
			lo, t1, g1 = t1, t2, g2
			t2 = lo + GOLD * (hi - lo)
			g2 = gapAt(B, t2, ex, ey, ez, rc, rho, dx, dy, dz, fx, fy, fz)
		end
	end
	local t = 0.5 * (lo + hi)
	return t,gapAt(B,t,ex,ey,ez,rc,rho,dx,dy,dz,fx,fy,fz)
end
local function deepest(A, B, ex, ey, ez, ux, uy, uz, dx, dy, dz, fx, fy, fz)
	local rc, rho = A.rc, A.rim
	local best, t, second = math.huge, 0
	if B.crown and B.r13*(ex-B.x)+B.r23*(ey-B.y)+B.r33*(ez-B.z)+rc>=B.crown.base then
		-- Different teeth can produce separate minima around the lip.
		-- Sample more closely than a flat's width, refine every local
		-- minimum, and keep the deepest without allocating a sample list.
		local step = math.pi/16
		local prev = gapAt(B,-step,ex,ey,ez,rc,rho,dx,dy,dz,fx,fy,fz)
		local cur = gapAt(B,0,ex,ey,ez,rc,rho,dx,dy,dz,fx,fy,fz)
		for k=0,31 do
			local nextGap = gapAt(B,(k+1)*step,ex,ey,ez,rc,rho,dx,dy,dz,fx,fy,fz)
			if cur<best then best,t=cur,k*step end
			if cur<=prev and cur<=nextGap and (cur<prev or cur<nextGap) then
				local a,g = refineRim(B,(k-1)*step,(k+1)*step,ex,ey,ez,rc,rho,dx,dy,dz,fx,fy,fz)
				if g<best then best,t=g,a end
			end
			prev,cur = cur,nextGap
		end
	else
		local RC, RS = RIMC[8], RIMS[8]
		local bk = 0
		for k = 0, 7 do
			local c, s = RC[k + 1], RS[k + 1]
			local g = ballGap(B, ex + rc * (c * dx + s * fx), ey + rc * (c * dy + s * fy), ez + rc * (c * dz + s * fz), rho)
			if g < best and (not B.sideRadius or g < best-1e-12) then best, bk = g, k end
		end
		local a,g = refineRim(B,(bk-1)*math.pi/4,(bk+1)*math.pi/4,ex,ey,ez,rc,rho,dx,dy,dz,fx,fy,fz)
		t = (g>=best or (B.sideRadius and g>=best-1e-12)) and bk*math.pi/4 or a
		-- A flat end meeting a round edge can sit equally deep on
		-- both sides of the edge normal. Rotating the entire ring to
		-- only one minimum gives a centred strike a sideways kick.
		if B.sideRadius and g<best-1e-12 and
			abs(gapAt(B,-t,ex,ey,ez,rc,rho,dx,dy,dz,fx,fy,fz)-g)<1e-12 then
			second = (-2*t)%(2*math.pi)
		end
	end
	local c, s = math.cos(t), math.sin(t)
	local nx, ny, nz = c * dx + s * fx, c * dy + s * fy, c * dz + s * fz
	return nx, ny, nz, uy * nz - uz * ny, uz * nx - ux * nz, ux * ny - uy * nx, second
end

-- A rounded corner can meet the flat interior of a baton's end while
-- the *entire* rim is clear. Look up the block's support toward the end,
-- then check that it projects inside the disk. n points from B to A.
local function diskPoint(A,B,ex,ey,ez,nx,ny,nz,margin,first,x,y,z)
	if not x then return end
	local px = B.x + B.r11*x + B.r12*y + B.r13*z
	local py = B.y + B.r21*x + B.r22*y + B.r23*z
	local pz = B.z + B.r31*x + B.r32*y + B.r33*z
	local dx,dy,dz = ex-px,ey-py,ez-pz
	local along = dx*nx+dy*ny+dz*nz
	local gap = along-A.rim
	-- Beyond the rim centre the corner is already inside the shaft.
	if along < 0 or gap >= margin then return end
	-- Give a point exactly on the seam to the rim, even after rotation.
	if dx*dx+dy*dy+dz*dz-along*along >= A.rc*A.rc-1e-12 then return end
	add(A,B,px+gap*nx,py+gap*ny,pz+gap*nz,nx,ny,nz,gap,0)
	-- Stay within the solver's end manifold budget. Keep the deepest
	-- point in place of the most distant potential rim contact.
	if C.n-first > A.rimN then
		local far = first+1
		for i=far+1,C.n-1 do if cSep[i]>cSep[far] then far=i end end
		keepDeeper(far)
	end
end

local function flatEnd(A,B,ex,ey,ez,nx,ny,nz,margin,first)
	local u,v,w = B.r11*nx+B.r21*ny+B.r31*nz,B.r12*nx+B.r22*ny+B.r32*nz,B.r13*nx+B.r23*ny+B.r33*nz
	if B.crown and w>0 then
		-- A whole tooth can fit inside the rim. Check local supports,
		-- including all corners on a level tip, against the disk.
		if B.r13*(ex-B.x)+B.r23*(ey-B.y)+B.r33*(ez-B.z)+A.r+margin<B.crown.base then return end
		local base = FEAT==18 and 100 or 200
		for sx=-1,1,2 do
			for sy=-1,1,2 do
				if sx*u>=-1e-12 and sy*v>=-1e-12 then
					for i=-1,1 do
						for j=-1,1 do
							FEAT = base+4*(3*(i+1)+j+1)+(sx+1)+(sy+1)//2
							diskPoint(A,B,ex,ey,ez,nx,ny,nz,margin,first,tw.piece.tip(B.crown,i,j,u,v,w,sx,sy))
						end
					end
				end
			end
		end
	else
		diskPoint(A,B,ex,ey,ez,nx,ny,nz,margin,first,tw.piece.corner(B,u,v,w))
	end
end

-- The closest surface alone is insufficient over a saw cut. Test
-- the other flank at each clipped shaft support. Keep the two sides
-- in a fixed local order, even if a tiny offset swaps the nearest one.
local function grooveSupport(A,B,margin,i)
	local nx,ny,nz = cNx[i],cNy[i],cNz[i]
	if B.r13*nx+B.r23*ny+B.r33*nz<=0 then return end
	local r = A.r
	local x,y,z = cPx[i]+r*nx-B.x,cPy[i]+r*ny-B.y,cPz[i]+r*nz-B.z
	local h = B.r13*x+B.r23*y+B.r33*z
	if h<=B.crown.base then return end
	local u,v = B.r11*nx+B.r21*ny+B.r31*nz,B.r12*nx+B.r22*ny+B.r32*nz
	local across = abs(v)>abs(u)
	local n = across and v or u
	if n==0 then return end
	local feature = cFeat[i]
	if n<0 then cFeat[i]=feature+50 end
	local d,a,b,c = tw.piece.opposite(B.crown,B.r11*x+B.r21*y+B.r31*z,B.r12*x+B.r22*y+B.r32*z,h,across)
	if not d or d-r>=margin then return end
	-- The other flank can project to a different point along an
	-- inclined shaft. Its ends belong to the rim.
	local px = x+B.x-d*(B.r11*a+B.r12*b+B.r13*c)
	local py = y+B.y-d*(B.r21*a+B.r22*b+B.r23*c)
	local pz = z+B.z-d*(B.r31*a+B.r32*b+B.r33*c)
	local t = (px-A.x)*A.r13+(py-A.y)*A.r23+(pz-A.z)*A.r33
	if abs(t)>=A.ec-1e-9 then return end
	local dx,dy,dz = A.x+t*A.r13-px,A.y+t*A.r23-py,A.z+t*A.r33-pz
	local side = across and B.r12*dx+B.r22*dy+B.r32*dz or B.r11*dx+B.r21*dy+B.r31*dz
	if side*n>=0 or B.r13*dx+B.r23*dy+B.r33*dz<=0 then return end
	local q = sqrt(dx*dx+dy*dy+dz*dz)
	dx,dy,dz = dx/q,dy/q,dz/q
	local gap = q-r
	px,py,pz = px+gap*dx,py+gap*dy,pz+gap*dz
	FEAT = feature+50
	if n>0 then
		add(A,B,px,py,pz,dx,dy,dz,gap,0)
	else
		add(A,B,cPx[i],cPy[i],cPz[i],nx,ny,nz,cSep[i],0)
		cFeat[i],cSep[i] = feature,gap
		cNx[i],cNy[i],cNz[i] = dx,dy,dz
		cPx[i],cPy[i],cPz[i] = px,py,pz
	end
end

-- A rim baton A against box B: the capsule's contacts less those on a dome's cap, then
-- each end's rim.
capsuleRim = function(A, B, margin)
	local before = C.n
	INCORE = true
	collide.capsuleBox(A, B, margin)
	INCORE = false
	local ux, uy, uz = A.r13, A.r23, A.r33
	local hl, r = A.hl, A.r
	local X, Y, Z = A.x, A.y, A.z
	local edge = hl * 0.999
	local j = before
	for i = before + 1, C.n do
		local nx, ny, nz = cNx[i], cNy[i], cNz[i]
		-- the ball's centre along the axis (the contact is r from it, against the normal)
		local s = (cPx[i] + nx * r - X) * ux + (cPy[i] + ny * r - Y) * uy + (cPz[i] + nz * r - Z) * uz
		local nu = nx * ux + ny * uy + nz * uz
		local cap = (s > edge and nu < -CAP_SIN) or (s < -edge and nu > CAP_SIN)
		if B.sideRadius then
			-- At the end plane the rim owns the contact. A temporary
			-- end sphere must never hit wood outside the shaft.
			cap = abs(s) >= A.ec-1e-9 or abs(s-r*nu) > A.ec
		end
		if not cap then
			j = j + 1
			if j ~= i then
				cA[j], cB[j], cSlot[j] = cA[i], cB[i], cSlot[i]
				cFeat[j] = cFeat[i]
				cPx[j], cPy[j], cPz[j] = cPx[i], cPy[i], cPz[i]
				cNx[j], cNy[j], cNz[j] = nx, ny, nz
				cSep[j] = cSep[i]
			end
		end
	end
	C.n = j
	if B.crown then
		for i=before+1,j do grooveSupport(A,B,margin,i) end
	end
	local ec, rc, rho = A.ec, A.rc, A.rim
	local reach = B.radius + r + margin
	reach = reach * reach
	for a = -1, 1, 2 do
		local ex, ey, ez = X + a * ec * ux, Y + a * ec * uy, Z + a * ec * uz
		local qx, qy, qz = ex - B.x, ey - B.y, ez - B.z
		if qx * qx + qy * qy + qz * qz < reach then
			-- the end's centre against the box: every rim point is within rc of it
			local dist, nx, ny, nz = pointBox(B, ex, ey, ez)
			if dist - rc - rho < margin then
				local dx, dy, dz, fx, fy, fz = rimDirs(A, ux, uy, uz, nx, ny, nz, B)
				local second
				if tw.body.tune.rimExact > 0 then
					-- (body.tune.rimExact) the ring turned so its first point is the rim's
					-- deepest: the end's centre's normal only approximates it where the box
					-- is round (an edge or a corner under the end)
					dx, dy, dz, fx, fy, fz, second = deepest(A, B, ex, ey, ez, ux, uy, uz, dx, dy, dz, fx, fy, fz)
				end
				local m2 = margin
				local first = C.n
				-- (features: the end, then the point round its rim)
				local fb = (a < 0) and 10 or 30
				FEAT = fb
				if sphereBox(A, B, ex + rc * dx, ey + rc * dy, ez + rc * dz, rho, margin) then
					m2 = cSep[C.n] + RIM_SPAN * rc
					if m2 > margin then m2 = margin end
				end
				local N = A.rimN
				local RC, RS = RIMC[N], RIMS[N]
				-- Keep the same contact budget. Space the other samples
				-- evenly along each arc between the equal minima.
				local split = second and math.max(1,math.min(N-1,math.floor(second*N/(2*math.pi)+0.5)))
				for k = 1, N - 1 do
					local c, s = RC[k + 1], RS[k + 1]
					if second then
						local t = k<=split and k*second/split or second+(k-split)*(2*math.pi-second)/(N-split)
						c,s = math.cos(t),math.sin(t)
					end
					FEAT = fb + k
					sphereBox(A, B, ex + rc * (c * dx + s * fx), ey + rc * (c * dy + s * fy), ez + rc * (c * dz + s * fz), rho, m2)
				end
				if B.sideRadius then
					FEAT = fb+8
					flatEnd(A,B,ex,ey,ez,-a*ux,-a*uy,-a*uz,margin,first)
				end
				-- the end's rim points are one manifold in the solver (core/world)
				local sl = (a < 0) and RIM_SLOT1 or RIM_SLOT2
				for k = first + 1, C.n do cSlot[k] = sl end
			end
		end
	end
	return C.n > before
end

-- The rim of baton R's ends against capsule O (a baton's side or a stake): contacts on
-- R, normals from O toward R.
local function rimCapsule(R, O, margin)
	local ux, uy, uz = R.r13, R.r23, R.r33
	local ec, rc, rho, orr = R.ec, R.rc, R.rim, O.r
	local ohl = O.hl
	local sx, sy, sz = O.x - O.r13 * ohl, O.y - O.r23 * ohl, O.z - O.r33 * ohl
	local vx, vy, vz = 2 * O.r13 * ohl, 2 * O.r23 * ohl, 2 * O.r33 * ohl
	local vv = vx * vx + vy * vy + vz * vz
	local ivv = vv > 1e-12 and 1 / vv or 0
	for a = -1, 1, 2 do
		local ex, ey, ez = R.x + a * ec * ux, R.y + a * ec * uy, R.z + a * ec * uz
		local t = ((ex - sx) * vx + (ey - sy) * vy + (ez - sz) * vz) * ivv
		if t < 0 then t = 0 elseif t > 1 then t = 1 end
		local wx, wy, wz = ex - sx - vx * t, ey - sy - vy * t, ez - sz - vz * t
		local dist = sqrt(wx * wx + wy * wy + wz * wz)
		if dist - rc - rho - orr < margin then
			local nx, ny, nz = 0, 0, 1
			if dist > 1e-9 then nx, ny, nz = wx / dist, wy / dist, wz / dist end
			local dx, dy, dz, fx, fy, fz = rimDirs(R, ux, uy, uz, nx, ny, nz)
			local m2 = margin
			local N = R.rimN
			local RC, RS = RIMC[N], RIMS[N]
			for k = 0, N - 1 do
				local c, s = RC[k + 1], RS[k + 1]
				local px, py, pz = ex + rc * (c * dx + s * fx), ey + rc * (c * dy + s * fy), ez + rc * (c * dz + s * fz)
				local tk = ((px - sx) * vx + (py - sy) * vy + (pz - sz) * vz) * ivv
				if tk < 0 then tk = 0 elseif tk > 1 then tk = 1 end
				local gx, gy, gz = px - sx - vx * tk, py - sy - vy * tk, pz - sz - vz * tk
				local L = sqrt(gx * gx + gy * gy + gz * gz)
				local sep = L - rho - orr
				if k == 0 and sep < margin then
					m2 = sep + RIM_SPAN * rc
					if m2 > margin then m2 = margin end
				end
				if sep < m2 then
					local mx, my, mz = nx, ny, nz
					if L > 1e-9 then mx, my, mz = gx / L, gy / L, gz / L end
					FEAT = ((a < 0) and 10 or 30) + k
					add(R, O, px - mx * rho, py - my * rho, pz - mz * rho, mx, my, mz, sep, (a < 0) and RIM_SLOT1 or RIM_SLOT2)
				end
			end
		end
	end
end

-- A shaft lying across the flat end presses along a chord. Clip that
-- line to the disk and the straight part of the other shaft. Sampling
-- only the rim would change the support with the heading of the shaft.
local function chord(R,O,x,y,z,nx,ny,nz,margin,slot,feat)
	local u,v,w = O.r13,O.r23,O.r33
	local dx,dy,dz = x-O.x,y-O.y,z-O.z
	local h = dx*nx+dy*ny+dz*nz
	local gap = h-O.r-R.rim
	if h <= 0 or gap >= margin then return false end
	local s = dx*u+dy*v+dz*w
	local px,py,pz = dx-s*u-h*nx,dy-s*v-h*ny,dz-s*w-h*nz
	local span = R.rc^2 - (px*px+py*py+pz*pz)
	if span < 0 then return false end
	local half = sqrt(span)
	local lo,hi = math.max(s-half,-O.ec),math.min(s+half,O.ec)
	if hi < lo then return false end
	local d = h-R.rim
	local ax,ay,az = O.x+d*nx,O.y+d*ny,O.z+d*nz
	FEAT = feat
	add(R,O,ax+lo*u,ay+lo*v,az+lo*w,nx,ny,nz,gap,slot)
	if hi-lo > 1e-9 then
		FEAT = feat+1
		add(R,O,ax+hi*u,ay+hi*v,az+hi*w,nx,ny,nz,gap,slot)
	end
	return true
end

-- An oblique lip contact can also be found from the opposite lip.
-- Compare midpoints of the two surface points, not one point on each
-- rod. Two 15 mm rings sampled to 0.05 degrees can differ by 26 µm.
local function uniqueLip(first,last)
	local j = C.n
	local nx,ny,nz = cNx[j],cNy[j],cNz[j]
	local h = cSep[j]*0.5
	local x,y,z = cPx[j]-h*nx,cPy[j]-h*ny,cPz[j]-h*nz
	for i=first,last do
		if cNx[i]*nx+cNy[i]*ny+cNz[i]*nz < -0.9999 then
			local d = cSep[i]*0.5
			local u,v,w = cPx[i]-d*cNx[i]-x,cPy[i]-d*cNy[i]-y,cPz[i]-d*cNz[i]-z
			if u*u+v*v+w*w <= 0.00003^2 then keepDeeper(i); return end
		end
	end
end

-- Each circular lip sees the other rod's actual shaft, lip and flat
-- disk. In particular, a whole pin top can fit inside the baton's end.
local function rodEnd(R,O,a,margin,first,last)
	local ux,uy,uz = R.r13,R.r23,R.r33
	local x,y,z = R.x+a*R.ec*ux,R.y+a*R.ec*uy,R.z+a*R.ec*uz
	local rc,rho = R.rc,R.rim
	local dist,nx,ny,nz = tw.piece.rodDistance(O,x,y,z)
	if dist-rc-rho >= margin then return end
	local slot = a < 0 and RIM_SLOT1 or RIM_SLOT2
	local feat = a < 0 and 10 or 30
	local dot = ux*O.r13 + uy*O.r23 + uz*O.r33
	if abs(dot) < 1e-10 and chord(R,O,x,y,z,-a*ux,-a*uy,-a*uz,margin,slot,feat) then return end
	local dx,dy,dz,fx,fy,fz = rimDirs(R,ux,uy,uz,nx,ny,nz)
	dx,dy,dz,fx,fy,fz = deepest(R,O,x,y,z,ux,uy,uz,dx,dy,dz,fx,fy,fz)
	local RC,RS = RIMC[R.rimN],RIMS[R.rimN]
	local m = margin
	for k=1,R.rimN do
		local c,s = RC[k],RS[k]
		local px,py,pz = x+rc*(c*dx+s*fx),y+rc*(c*dy+s*fy),z+rc*(c*dz+s*fz)
		local d,mx,my,mz = tw.piece.rodDistance(O,px,py,pz)
		local gap = d-rho
		if gap < m and a*(mx*ux+my*uy+mz*uz) <= 1e-8 then
			FEAT = feat+k-1
			add(R,O,px-rho*mx,py-rho*my,pz-rho*mz,mx,my,mz,gap,slot)
			if first then uniqueLip(first,last) end
			if k == 1 then m = math.min(m,gap+RIM_SPAN*rc) end
		end
	end
end

-- Capsule against capsule where either is a rim baton: the closest points of the two
-- segments as capsuleCapsule finds them, unless that contact is on a rim baton's cap;
-- then each rim baton's ends against the other as a capsule.
capsuleCapsuleRim = function(A, B, margin)
	local before = C.n
	local ahl, bhl = A.hl, B.hl
	local rods = tw.body.tune.rounded > 0 and (A.rim or 0) > 0 and (B.rim or 0) > 0
	if rods then ahl,bhl = A.ec,B.ec end
	local aux, auy, auz = A.r13, A.r23, A.r33
	local bux, buy, buz = B.r13, B.r23, B.r33
	local ax, ay, az = aux * ahl, auy * ahl, auz * ahl
	local bx, by, bz = bux * bhl, buy * bhl, buz * bhl
	local p1x, p1y, p1z = A.x - ax, A.y - ay, A.z - az
	local p2x, p2y, p2z = B.x - bx, B.y - by, B.z - bz
	local d1x, d1y, d1z = 2 * ax, 2 * ay, 2 * az
	local d2x, d2y, d2z = 2 * bx, 2 * by, 2 * bz
	local rx, ry, rz = p1x - p2x, p1y - p2y, p1z - p2z
	local a = d1x * d1x + d1y * d1y + d1z * d1z
	local e = d2x * d2x + d2y * d2y + d2z * d2z
	local f = d2x * rx + d2y * ry + d2z * rz
	local c = d1x * rx + d1y * ry + d1z * rz
	local b = d1x * d2x + d1y * d2y + d1z * d2z
	local den = a * e - b * b
	local s = 0
	if den > 1e-12 then
		s = (b * f - c * e) / den
		if s < 0 then s = 0 elseif s > 1 then s = 1 end
	end
	local t = (b * s + f) / e
	if t < 0 then
		t = 0
		s = -c / a
		if s < 0 then s = 0 elseif s > 1 then s = 1 end
	elseif t > 1 then
		t = 1
		s = (b - c) / a
		if s < 0 then s = 0 elseif s > 1 then s = 1 end
	end
	local cax, cay, caz = p1x + d1x * s, p1y + d1y * s, p1z + d1z * s
	local cbx, cby, cbz = p2x + d2x * t, p2y + d2y * t, p2z + d2z * t
	local nx, ny, nz = cax - cbx, cay - cby, caz - cbz
	local d = sqrt(nx * nx + ny * ny + nz * nz)
	if d < 1e-9 then
		nx, ny, nz, d = 0, 0, 1, 0
	else
		nx, ny, nz = nx / d, ny / d, nz / d
	end
	local sep = d - A.r - B.r
	if rods then
		-- The straight sections reach the lip centers. The spheres of
		-- the extended segments overhang the ends, so use only a true
		-- interior crossing and let the lips own the boundaries.
		if sep >= margin then return false end
		if s>0 and s<1 and t>0 and t<1 then
			FEAT = 1
			add(A,B,cax-nx*A.r,cay-ny*A.r,caz-nz*A.r,nx,ny,nz,sep,0)
		end
		local first = C.n+1
		for a=-1,1,2 do rodEnd(A,B,a,margin) end
		local last = C.n
		for a=-1,1,2 do rodEnd(B,A,a,margin,first,last) end
		return C.n > before
	end
	if sep < margin then
		-- on A's cap: the contact is r against n from an end ball; on B's, r along n
		local nua, nub = nx * aux + ny * auy + nz * auz, nx * bux + ny * buy + nz * buz
		local capA = (A.rim or 0) > 0 and ((s >= 1 and nua < -CAP_SIN) or (s <= 0 and nua > CAP_SIN))
		local capB = (B.rim or 0) > 0 and ((t >= 1 and nub > CAP_SIN) or (t <= 0 and nub < -CAP_SIN))
		if not capA and not capB then
			FEAT = 1
			add(A, B, cax - nx * A.r, cay - ny * A.r, caz - nz * A.r, nx, ny, nz, sep, 0)
		end
	end
	if (A.rim or 0) > 0 then rimCapsule(A, B, margin) end
	if (B.rim or 0) > 0 then rimCapsule(B, A, margin) end
	return C.n > before
end

-- Depth in metres at rest. For placements between throws only. Keep
-- the solver's contact buffer intact even when probing a crowded pitch.
function collide.depth(a,b)
	if a == b or (a.x-b.x)^2+(a.y-b.y)^2+(a.z-b.z)^2 >= (a.radius+b.radius)^2 then return 0 end
	local before = C.n
	if a.shape == 1 and b.shape == 1 then collide.boxBox(a,b,0)
	elseif a.shape == 1 then collide.capsuleBox(b,a,0)
	elseif b.shape == 1 then collide.capsuleBox(a,b,0)
	else collide.capsuleCapsule(a,b,0) end
	local depth = 0
	for i = before+1, C.n do depth = math.max(depth,-C.sep[i]) end
	C.n = before
	return depth
end

tw.collide = collide
