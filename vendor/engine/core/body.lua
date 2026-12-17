-- Rigid bodies: the baton (a capsule) and kubbs and the king (boxes).
-- Pure Lua: no playdate.*.
--
-- A body is one flat table of numbers so the physics step makes no garbage:
--   x, y, z          center of mass (world meters)
--   vx, vy, vz       linear velocity
--   qw, qx, qy, qz   orientation (body local -> world)
--   wx, wy, wz       angular velocity, world frame (rad/s)
--   r11 .. r33       rotation matrix of q, row-major; column 3 is the local z
--                    axis, which is the long axis of every piece
--   i11 .. i33       inverse inertia tensor in the world frame (symmetric)
-- Local frame: z is the long axis (a standing kubb has local z up; the
-- baton's segment runs along local z).
import "core/tw"
import "core/quat"
import "core/piece"

local quat = tw.quat
local sqrt = math.sqrt

local body = {}

body.BOX, body.CAPSULE = 1, 2

body.kinds = tw.piece.kinds

-- Core uses the inexpensive shape. The session control keeps the old cuts
-- for comparison. The rounded profile replaces the cuts wherever enabled.
--   realWeights  1: each kind's mass is body.weights[kind] instead of kinds[kind].mass,
--                and its inertia follows (the same formulas). Read when a body is made.
--   batonEnd     1: a baton's ends are a flat face with a rounded rim of batonRim (m),
--                as a real baton's are, instead of a capsule's domes (core/collide
--                meets the rim; a baton's side is the capsule's as before)
--   batonRim     m: the rim's radius (the owner's photograph: about 6 to 8 mm on 44 mm)
--   rimPoints    the points of each end's rim core/collide meets (4 or 8, evenly round it,
--                the first turned most against the other piece): 4 lets a box's edge sink
--                up to rc (1 - cos 45) sin(tip) between two of them, 8 rc (1 - cos 22.5) sin(tip)
--   bevel        1: a kubb's and the king's four long edges are cut flat, a chamfer of
--                bevelSize (m) each way. Historical approximation, superseded in
--                the study by the rounded profile. The control is an octagonal prism
--                (core/collide prismPrism, groundPrism; a baton meets it as before)
--   rimExact     1: against a box the ring is turned so its first point is the rim's deepest
--                (eight samples and a golden-section search), not the end centre's normal's
--                guess at it, which misses where the box is round (an edge or corner under it)
body.tune = {
	realWeights = 0,
	batonEnd = 0,
	batonRim = body.kinds.baton.rim,
	rimPoints = 4,
	rimExact = 0,
	bevel = 0,
	bevelSize = tw.piece.legacy.cut,
	rounded = 0,
	crown = 0, -- carve the King's crossed grooves into the rounded profile
	profileInertia = 0, -- include the material removed at edges, grooves and rims
	recoverContact = 0, -- recover invalid surface points in deep rounded block overlaps
}
body.weights = tw.piece.legacy.weights

-- The mass a new body of kind k (named kind) gets.
function body.massOf(kind, k)
	if body.tune.realWeights > 0 and body.weights[kind] then return body.weights[kind] end
	return k.mass
end

-- Principal moments of inertia (kg m^2) about the local axes.
-- Box (full sides a, b, c): Ix = m (b^2 + c^2) / 12, and so on.
-- Baton: a real baton is a solid wooden cylinder (the capsule is only its
-- collision shape), so it gets the solid cylinder's inertia:
-- axial m r^2 / 2, transverse m (3 r^2 + L^2) / 12. The optional measured
-- profile integrates these moments from each section of the actual shape.
function body.inertia(k, mass)
	local m = mass or k.mass
	if body.tune.profileInertia > 0 and not k.static then
		local p
		if k.shape==1 and k.sideRadius and k.hx==k.hy and body.tune.rounded>0 then
			p = tw.piece.properties(k, k.crownCut and body.tune.crown>0 and tw.piece.crown(k) or nil)
		elseif k.shape==2 and k.length and body.tune.batonEnd>0 then
			p = tw.piece.properties(k,nil,body.tune.batonRim)
		end
		if p then return m*p.transverse,m*p.transverse,m*p.axial,p end
	end
	if k.shape == 1 then
		local a, b, c = 2 * k.hx, 2 * k.hy, 2 * k.hz
		return m * (b * b + c * c) / 12, m * (a * a + c * c) / 12, m * (a * a + b * b) / 12
	end
	local r, L = k.r, k.length
	local t = m * (3 * r * r + L * L) / 12
	return t, t, 0.5 * m * r * r
end

-- The shaft ends in a disk swept by a ball of radius rho. Recompute
-- the enclosing sphere too when a pitch sets its own exposed pin size.
function body.rodRim(b, rho)
	b.rim, b.rc, b.ec = rho, b.r - rho, b.hl + b.r - rho
	b.radius = sqrt(b.ec * b.ec + b.rc * b.rc) + rho
	b.rimN = (body.tune.rimPoints >= 8) and 8 or 4
end

function body.new(kind, id, shape)
	local k = shape or body.kinds[kind]
	assert(k, "unknown body kind " .. tostring(kind))
	local mass = body.massOf(kind, k)
	local Ix, Iy, Iz, properties = body.inertia(k, mass)
	local b = {
		kind = kind, id = id or kind, shape = k.shape,
		hx = k.hx or 0, hy = k.hy or 0, hz = k.hz or 0,
		hl = k.hl or 0, r = k.r or 0,
		-- the baton's real end (tune.batonEnd): rim radius, and the rim's circle (radius
		-- rc, its centre ec along the axis from the centre); rim 0 is a capsule's dome
		rim = 0, rc = 0, ec = 0, rimN = 0,
		-- (tune.bevel) a box's long edges' chamfer, m each way; 0 square
		bevel = 0,
		seated = false,      -- (world.tune.seatHold) its base held in the turf (world.addPiece)
		m = mass, im = 1 / mass,
		properties = properties,
		Ix = Ix, Iy = Iy, Iz = Iz, iIx = 1 / Ix, iIy = 1 / Iy, iIz = 1 / Iz,
		x = 0, y = 0, z = 0, vx = 0, vy = 0, vz = 0,
		qw = 1, qx = 0, qy = 0, qz = 0, wx = 0, wy = 0, wz = 0,
		r11 = 1, r12 = 0, r13 = 0, r21 = 0, r22 = 1, r23 = 0, r31 = 0, r32 = 0, r33 = 1,
		i11 = 0, i12 = 0, i13 = 0, i22 = 0, i23 = 0, i33 = 0,
		awake = false, sleepTime = 0, everAwake = false,
		wokeStep = -1,       -- the step a touch woke it in (world.step wakes the group it rests against)
		bounceStep = -1,     -- the last step it bounced off another piece (world.step's restitution)
		rowStep = -1,        -- the last step it was in a bounce group that spread past the pieces that bounce
		cStep = -1,          -- the last step it had a contact (world.step: a body with none moves by
		                     -- the trapezoid)
		-- what holds it up and what it waits for before it sleeps (world.step, phase 8):
		restStep = -1,       -- the last step it pressed on a sleeping or static piece
		propStep = -1,       -- the last step it pressed on an awake piece, propBy
		propBy = false,
		mateStep = -1,       -- the last step it pressed on an awake piece, and mateMin the
		mateMin = 0,         -- least sleep timer among those pieces (the step before)
		-- bounding sphere radius about the center
		radius = (k.shape == 1) and sqrt(k.hx ^ 2 + k.hy ^ 2 + k.hz ^ 2) or (k.hl + k.r),
		-- the outcome of the throw
		toppled = false, touched = false, leftPitch = false,
		-- ground contact slots (one per box corner or capsule end) for warm
		-- starting: accumulated impulses from the last step that had them
		gStamp = {}, gN = {}, gT1 = {}, gT2 = {}, gDig = {}, gBite = {}, gMf = {}, gEf = {}, gYf = {},
		groundImpulse = 0,   -- sum of ground normal impulses in this step
		dig = 0,             -- extra rolling-resistance lever from digging in (m), decays
		plough = 0,          -- m slid on the ground since it last left it (snow piles up)
		impact = -1,         -- the last step a ground contact arrived faster than restitutionSpeed
		index = 0,
	}
	if kind == "baton" and body.tune.batonEnd > 0 then
		body.rodRim(b, body.tune.batonRim)
	elseif kind == "stake" and body.tune.rounded > 0 then
		body.rodRim(b, k.rim)
	end
	if k.shape == 1 and not k.static then
		if body.tune.rounded > 0 and k.sideRadius then
			b.sideRadius, b.endRadius = k.sideRadius, k.endRadius
			b.ring = tw.piece.ring(k, k.endRadius)
			if k.crownCut and body.tune.crown>0 then b.crown = tw.piece.crown(k) end
		elseif body.tune.bevel > 0 then b.bevel = body.tune.bevelSize end
	end
	if k.static then
		-- infinite mass: no impulse moves it
		b.static = true
		b.im, b.iIx, b.iIy, b.iIz = 0, 0, 0, 0
	end
	-- (a rim baton's ground contacts: rimN points an end, slots 1 .. 2 rimN)
	-- (a bevelled box's: its sixteen vertices)
	for i = 1, (b.rimN > 4) and 2 * b.rimN or ((b.bevel > 0) and 16 or 8) do
		b.gStamp[i], b.gN[i], b.gT1[i], b.gT2[i], b.gDig[i], b.gBite[i] = -1, 0, 0, 0, 0, 0
		b.gMf[i], b.gEf[i] = 1, 1   -- the ground texture's friction and bounce factors
		b.gYf[i] = 1   -- (world.tune.ground) the ground's yield factor under this slot (its dig and bite)
	end
	-- (world.tune.islands) the pair contacts' warm starts, by partner and feature: made with
	-- the body and filled in place, so a step makes no tables (24 slots, grown only past them)
	local pw = { n = 0, S = {}, F = {}, B = {}, N = {}, X = {}, Y = {}, Z = {} }
	for i = 1, 24 do
		pw.S[i], pw.F[i], pw.B[i], pw.N[i], pw.X[i], pw.Y[i], pw.Z[i] = -1, 0, false, 0, 0, 0, 0
	end
	b.pw = pw
	body.updateDerived(b)
	return b
end

-- Rotation matrix and world inverse inertia from the quaternion.
function body.updateDerived(b)
	local r11, r12, r13, r21, r22, r23, r31, r32, r33 = quat.toMatrix(b.qw, b.qx, b.qy, b.qz)
	b.r11, b.r12, b.r13, b.r21, b.r22, b.r23, b.r31, b.r32, b.r33 = r11, r12, r13, r21, r22, r23, r31, r32, r33
	-- I^-1 world = R diag(iI) R^T
	local a, c, e = b.iIx, b.iIy, b.iIz
	b.i11 = r11 * r11 * a + r12 * r12 * c + r13 * r13 * e
	b.i12 = r11 * r21 * a + r12 * r22 * c + r13 * r23 * e
	b.i13 = r11 * r31 * a + r12 * r32 * c + r13 * r33 * e
	b.i22 = r21 * r21 * a + r22 * r22 * c + r23 * r23 * e
	b.i23 = r21 * r31 * a + r22 * r32 * c + r23 * r33 * e
	b.i33 = r31 * r31 * a + r32 * r32 * c + r33 * r33 * e
end

function body.setPose(b, x, y, z, qw, qx, qy, qz)
	b.x, b.y, b.z = x, y, z
	b.qw, b.qx, b.qy, b.qz = quat.normalize(qw or 1, qx or 0, qy or 0, qz or 0)
	body.updateDerived(b)
end

function body.setVelocity(b, vx, vy, vz, wx, wy, wz)
	b.vx, b.vy, b.vz = vx or 0, vy or 0, vz or 0
	b.wx, b.wy, b.wz = wx or 0, wy or 0, wz or 0
end

-- Exact torque-free motion for a symmetric body (Ix = Iy). Its world
-- angular momentum L and axial spin are constant. Write the angular
-- velocity as L/Ix plus a turn about local z. The first rotates the
-- entire frame on the left, the second spins within it on the right.
function body.freeTurn(b, wx, wy, wz, dt)
	local ax, ay, az = b.r13, b.r23, b.r33
	local turn = (1 - b.Iz / b.Ix) * (wx * ax + wy * ay + wz * az)
	local x, y, z = wx - turn * ax, wy - turn * ay, wz - turn * az
	local rate = sqrt(x*x + y*y + z*z)
	if rate == 0 then return end
	local qw, qx, qy, qz = quat.fromAxisAngle(x/rate, y/rate, z/rate, rate*dt)
	qw, qx, qy, qz = quat.mul(qw, qx, qy, qz, b.qw, b.qx, b.qy, b.qz)
	if turn ~= 0 then
		qw, qx, qy, qz = quat.mul(qw, qx, qy, qz, quat.fromAxisAngle(0, 0, 1, turn*dt))
	end
	b.qw, b.qx, b.qy, b.qz = quat.normalize(qw, qx, qy, qz)
	body.updateDerived(b)
	b.wx, b.wy, b.wz = x + turn*b.r13, y + turn*b.r23, z + turn*b.r33
end

-- World inverse inertia times a vector.
function body.invInertiaMul(b, x, y, z)
	return b.i11 * x + b.i12 * y + b.i13 * z,
		b.i12 * x + b.i22 * y + b.i23 * z,
		b.i13 * x + b.i23 * y + b.i33 * z
end

-- Angular momentum about the center, world frame: I_world w = R I R^T w.
function body.angularMomentum(b)
	local wx, wy, wz = b.wx, b.wy, b.wz
	-- to body frame
	local lx = b.r11 * wx + b.r21 * wy + b.r31 * wz
	local ly = b.r12 * wx + b.r22 * wy + b.r32 * wz
	local lz = b.r13 * wx + b.r23 * wy + b.r33 * wz
	lx, ly, lz = lx * b.Ix, ly * b.Iy, lz * b.Iz
	return b.r11 * lx + b.r12 * ly + b.r13 * lz,
		b.r21 * lx + b.r22 * ly + b.r23 * lz,
		b.r31 * lx + b.r32 * ly + b.r33 * lz
end

-- Kinetic energy (J), and kinetic plus potential with gravity g above z = 0.
function body.kinetic(b)
	local Lx, Ly, Lz = body.angularMomentum(b)
	return 0.5 * b.m * (b.vx * b.vx + b.vy * b.vy + b.vz * b.vz)
		+ 0.5 * (Lx * b.wx + Ly * b.wy + Lz * b.wz)
end

function body.energy(b, g)
	return body.kinetic(b) + b.m * g * b.z
end

-- The world z of the body's lowest point.
function body.lowestZ(b)
	if b.sideRadius then return b.z - tw.piece.extent(b, b.r31, b.r32, b.r33) end
	if b.shape == 1 then
		local c = b.bevel or 0
		if c > 0 then
			-- (tune.bevel) the octagon's lowest vertex: no corner of the square is left
			local a, e = math.abs(b.r31), math.abs(b.r32)
			local p, q = b.hx * a + (b.hy - c) * e, (b.hx - c) * a + b.hy * e
			return b.z - b.hz * math.abs(b.r33) - ((p > q) and p or q)
		end
		return b.z - (b.hx * math.abs(b.r31) + b.hy * math.abs(b.r32) + b.hz * math.abs(b.r33))
	end
	if (b.rim or 0) > 0 then
		-- the lower end's rim: its circle's lowest point, less the rim's radius
		local u = math.abs(b.r33)
		return b.z - b.ec * u - b.rc * sqrt(math.max(0, 1 - u * u)) - b.rim
	end
	return b.z - b.hl * math.abs(b.r33) - b.r
end

-- Is the long axis within `sinTol` (sine of the angle) of parallel to the ground?
function body.lying(b, sinTol)
	return math.abs(b.r33) <= sinTol
end

-- Would a box fall if whatever it leans on were taken away? True when the
-- plumb line through its centre lands outside the end face it stands on.
-- A saved pose may pass the shape and the last row of its rotation
-- instead of constructing a live body.
function body.wouldFall(b, r31, r32, r33)
	if not r31 then r31, r32, r33 = b.r31, b.r32, b.r33 end
	local up = math.abs(r33)
	local a, e = math.abs(r31), math.abs(r32)
	if b.sideRadius then
		-- The moment about the support point changes sign when the
		-- vertical through the centre passes the centre of the end arc.
		local r, f = b.sideRadius, b.endRadius
		local x = math.max(0, (b.hz-f)*a - (b.hx-r)*up)
		local y = math.max(0, (b.hz-f)*e - (b.hy-r)*up)
		return x*x + y*y > ((r-f)*up)^2
	end
	if (b.bevel or 0) > 0 and b.hz * (a + e) > (b.hx + b.hy - b.bevel) * up then return true end   -- (tune.bevel) the octagon
	return b.hz * a > b.hx * up or b.hz * e > b.hy * up
end

tw.body = body
