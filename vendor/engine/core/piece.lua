-- SI units. I.B, U.S. Championship Rules v4.0. Dimensions are specified;
-- the King uses the largest allowed envelope. Weights are recommendations.
-- Radius estimates are independent of the dimensions and of the legacy cuts.
import "core/tw"
local abs, sqrt = math.abs, math.sqrt
local piece = {}

local function block(w, h, mass, low, high)
	return { shape = 1, hx = w / 2, hy = w / 2, hz = h / 2, mass = mass,
		minMass = low, maxMass = high, sideRadius = 0.006, endRadius = 0.0015 }
end
local function rod(length, diameter, rim, mass)
	local r = diameter / 2
	return { shape = 2, length = length, hl = length / 2 - r, r = r, rim = rim, mass = mass }
end
local k = block(0.070, 0.150, 0.400, 0.300, 0.500)
local king = block(0.090, 0.300, 1.200, 0.800, 1.300)
king.crownCut = 0.073
king.tipFraction = 1/15 -- estimated 6 mm flats on a 90 mm King
local baton = rod(0.300, 0.044, 0.007, 0.250)
baton.minMass, baton.maxMass = 0.200, 0.300
local stake = rod(0.150, 0.019, 0.002, 1) -- exposed portion only, fixed
stake.static = true
piece.kinds = { kubb = k, king = king, baton = baton, stake = stake }
-- Existing session settings. These numbers preserve the control and are not
-- attributed to the rulebook or to a scale. The King uses box volume.
local function volume(b) return (2*b.hx) * (2*b.hy) * (2*b.hz) end
piece.legacy = { cut = 0.007, hitRadius = 0.010, weights = {
	kubb = 0.46, king = 0.46 * volume(king) / volume(k), baton = 0.32,
} }

-- Two through cuts each way leave nine small flats. The saw angle follows
-- from the depth and the width left at each tip, including the end return.
-- The cuts stop short of the four corner arcs, so ground support and the
-- convex envelope are unchanged. Dimensions here and below are local.
local profiles = setmetatable({}, {__mode="k"})
local function crownEdges(p)
	local lines,last = {},#p.rows
	local top,corner = p.rows[last],p.a-p.r
	for x=1,6 do
		for y=1,6 do
			local ex,ey = x==1 or x==6,y==1 or y==6
			-- The corner arcs are already on the block's support ring.
			-- End straight edges on the tangent to that arc.
			if x%2==1 then
				local a,b = top[x],top[x+1]
				if ey and x==1 then a=-corner elseif ey and x==5 then b=corner end
				lines[#lines+1] = {a,top[y],p.h,b,top[y],p.h}
				lines[#lines+1] = {top[y],a,p.h,top[y],b,p.h}
			end
			if not (ex and ey) then
				-- The crease between two ramps is straight. A crease
				-- along the outside also follows the rounded return.
				local a = p.rows[1]
				for i=(ex or ey) and 2 or last,last do
					local b = p.rows[i]
					lines[#lines+1] = {a[x],a[y],a.z,b[x],b[y],b.z}
					a = b
				end
			end
		end
	end
	return lines
end
function piece.crown(k)
	local a,h,e = k.hx,k.hz,k.endRadius
	local tip,depth = 2*a*k.tipFraction, 2*h*k.crownCut
	local p = profiles[k]
	if p and p.a==a and p.h==h and p.e==e and p.r==k.sideRadius and p.tip==tip and p.depth==depth then return p end
	local inner, outer = tip/2, a-e-tip
	assert(inner < outer and outer < a-k.sideRadius and depth > e, "crown cuts outside straight sides")
	local c,s = (inner+outer)/2, (outer-inner)/(2*depth)
	p = { a=a,h=h,e=e,r=k.sideRadius,tip=tip,depth=depth,base=h-depth,groove=c,slope=s }
	-- Heights of the base, the shoulder and four steps around the top
	-- return. Each row lists the three intervals of wood along either axis.
	p.rows = {}
	for i=-1,4 do
		local t = math.max(0,i)*math.pi/8
		local z = i==-1 and p.base or h-e+e*math.sin(t)
		local w,g = a-e+e*math.cos(t), s*(z-p.base)
		p.rows[i+2] = {z=z, -w,-c-g, -c+g,c-g, c+g,w}
	end
	p.edges = crownEdges(p)
	profiles[k] = p
	return p
end

-- Sectional area and integral of x² (also y²) for the uniform timber.
-- The two strips of missing wood in each direction lie inside the four
-- rounded corners. Subtract each corner square and restore its quadrant.
local function section(k,p,r,z)
	if k.shape == 2 then return math.pi*r*r, math.pi*r^4/4 end
	local b = k.hx-k.sideRadius
	local w = b+r
	local g = p and math.max(0,z-p.base)*p.slope or 0
	local c = p and p.groove or 0
	local span = 2*w-4*g
	local integral = 2*(w^3-((c+g)^3-(c-g)^3))/3
	local cut = r*r*(1-math.pi/4)
	local moment = b*b*cut + b*r^3/3 + r^4*(1/3-math.pi/16)
	return span*span-4*cut, span*integral-4*moment
end

-- Uniform-density moments about the model origin, per kg. Report the
-- implied centroid separately: shifting a body's origin also needs a pose
-- and contact-frame migration. Integrate the straight parts and the cuts
-- as polynomials, and the roundovers in angle, once per profile.
local moments = setmetatable({}, {__mode="k"})
function piece.properties(k,p,rim)
	local rod = k.shape==2
	local h,r,e = rod and k.length/2 or k.hz, rod and k.r or k.sideRadius, rod and rim or k.endRadius
	local m = moments[k]
	if m and m.h==h and m.r==r and m.e==e and m.a==k.hx and m.profile==p then return m end
	local volume,first,transverse,axial = 0,0,0,0
	local function add(z,radius,dz)
		local area,j = section(k,p,radius,z)
		volume,first = volume+area*dz,first+z*area*dz
		transverse,axial = transverse+(area*z*z+j)*dz,axial+2*j*dz
	end
	-- Three-point Gauss rule, exact for polynomials through degree five.
	local function straight(lo,hi)
		local mid,w = (lo+hi)/2,(hi-lo)/2
		local d = w*sqrt(3/5)
		add(mid-d,r,w*5/9)
		add(mid,r,w*8/9)
		add(mid+d,r,w*5/9)
	end
	straight(-h+e,p and p.base or h-e)
	if p then straight(p.base,h-e) end
	if e>0 then
		-- Composite Simpson rule over a quarter turn at both ends.
		local dt = math.pi/64
		for i=0,32 do
			local cs = math.cos(i*dt)
			local z = h-e+e*math.sin(i*dt)
			local dz = dt*e*cs*((i==0 or i==32) and 1 or i%2==0 and 2 or 4)/3
			add(-z,r-e+e*cs,dz)
			add(z,r-e+e*cs,dz)
		end
	end
	m = {h=h,r=r,e=e,a=k.hx,profile=p,volume=volume,centerZ=first/volume,
		transverse=transverse/volume,axial=axial/volume}
	moments[k] = m
	return m
end

-- Signed distance to a cylinder with a rounded lip, and its outward
-- normal. Work along and across the axis in world space so axial roll
-- cannot affect contact. The flat face includes the whole inner disk.
function piece.rodDistance(b, x, y, z)
	local ux, uy, uz = b.r13, b.r23, b.r33
	x, y, z = x-b.x, y-b.y, z-b.z
	local h = x*ux + y*uy + z*uz
	local px, py, pz = x-h*ux, y-h*uy, z-h*uz
	local r = sqrt(px*px + py*py + pz*pz)
	local side, endGap = r-b.rc, abs(h)-b.ec
	local sign = h < 0 and -1 or 1
	if side > 0 and endGap > 0 then
		local d = sqrt(side*side + endGap*endGap)
		local a, c = side/(d*r), sign*endGap/d
		return d-b.rim, a*px+c*ux, a*py+c*uy, a*pz+c*uz
	end
	if endGap >= side then return endGap-b.rim, sign*ux, sign*uy, sign*uz end
	if r < 1e-12 then
		-- On the shaft axis any perpendicular is a nearest exit.
		if abs(ux) < 0.9 then
			local d = sqrt(uy*uy+uz*uz)
			return side-b.rim, 0, uz/d, -uy/d
		end
		local d = sqrt(ux*ux+uy*uy)
		return side-b.rim, uy/d, -ux/d, 0
	end
	return side-b.rim, px/r, py/r, pz/r
end

-- A box with independent rounding along the shaft (R) and at the ends (e).
-- Sum of a box with half sides (hx-R, hy-R, hz-e), an xy disk of radius
-- R-e and a ball of radius e. The disk is why the end is still broad.
-- All directions in this module are local. No allocations during a step.
function piece.extent(b, x, y, z)
	local r, e = b.sideRadius or 0, b.endRadius or 0
	return (b.hx - r) * abs(x) + (b.hy - r) * abs(y) + (b.hz - e) * abs(z)
		+ (r - e) * sqrt(x*x + y*y) + e * sqrt(x*x + y*y + z*z)
end

-- Support point of a rounded block along a unit direction. On a tie the
-- support is an edge or a face. Its boundary is handled by the rim.
function piece.corner(b,x,y,z)
	if abs(x)<1e-12 or abs(y)<1e-12 or abs(z)<1e-12 then return nil end
	local r,e = b.sideRadius,b.endRadius
	local d = e + (r-e)/sqrt(x*x+y*y)
	return (x<0 and r-b.hx or b.hx-r) + x*d,
		(y<0 and r-b.hy or b.hy-r) + y*d,
		(z<0 and e-b.hz or b.hz-e) + z*e
end

-- Signed gap to the surface and its outward unit normal. On the medial
-- axis choose x, then y, then z. The nearest point is p - gap * normal.
local function distance(x, y, z, hx, hy, hz, dr, e)
	-- Fold once per axis. Reuse the signs for the outward normal and
	-- avoid three library calls at every step of the edge search.
	local a, c, s = 1, 1, 1
	if x < 0 then x, a = -x, -1 end
	if y < 0 then y, c = -y, -1 end
	if z < 0 then z, s = -z, -1 end
	local u, v, w = x - hx, y - hy, z - hz
	local d
	if u > 0 and v > 0 then
		d = sqrt(u*u + v*v)
		a, c = a*(u/d), c*(v/d)
	elseif u >= v then
		d, c = u, 0
	else
		d, a = v, 0
	end
	d = d - dr
	if d > 0 and w > 0 then
		local l = sqrt(d*d + w*w)
		return l - e, a*d/l, c*d/l, s*w/l
	end
	if w > d then return w - e, 0, 0, s end
	return d - e, a, c, 0
end
piece.blockDistance = distance -- uncut block, inset dimensions already known

local function ramp(p,h,u,v,sx,sy,y)
	local s = p.slope
	-- Project onto one ramp, then onto the intersection of both if
	-- needed. Above the flats the projection stops at the tip.
	local weight = 1+s*s
	local t = (h+s*u)/weight
	if s*math.min(t,p.depth)>v then t = (h+s*(u+v))/(1+2*s*s) end
	local w,lip = abs(y),p.a-p.e
	local side = p.a
	if w>lip and t>p.depth-p.e then
		-- A through cut can meet the rounded end of the other axis.
		-- Minimise weight*(height-t)^2 + max(0,w-side)^2 around the
		-- quarter circle. Its derivative changes sign only once.
		local lo,hi = 0,math.pi/2
		for _=1,21 do
			local a = (lo+hi)/2
			local sn,cs = math.sin(a),math.cos(a)
			local slope = weight*(p.depth-p.e+p.e*sn-t)*cs + math.max(0,w-lip-p.e*cs)*sn
			if slope<0 then lo=a else hi=a end
		end
		local a = (lo+hi)/2
		t,side = p.depth-p.e+p.e*math.sin(a),lip+p.e*math.cos(a)
	else
		t = math.min(t,p.depth)
	end
	local a,b,f = sx*math.max(0,s*t-u),sy*math.max(0,s*t-v),h-t
	if w>side then b = y<0 and side-w or w-side end
	local q = sqrt(a*a+b*b+f*f)
	if q==0 then return 0,0,0,1 end
	return q,a/q,b/q,f/q
end

-- A point above a groove can lie within a shaft radius of both
-- teeth. For the opposite flank the distance into its half is negative.
-- The second ramp still clips the contact, including at a through cut.
function piece.opposite(p,x,y,z,acrossY)
	if acrossY then x,y=y,x end
	local h,u,v = z-p.base,abs(x)-p.groove,abs(y)-p.groove
	if h<=p.slope*abs(u) then return end -- projection below the cut
	local sx = (x<0 and -1 or 1)*(u<0 and -1 or 1)
	local sy = (y<0 and -1 or 1)*(v<0 and 1 or -1)
	local q,a,b,f = ramp(p,h,-abs(u),abs(v),sx,sy,y)
	if acrossY then return q,b,a,f end
	return q,a,b,f
end

-- For a point over a groove, the closer tooth is on the same side of
-- the groove's centre. Write u,v for distances from the saw centre lines
-- and t for height above their bottoms. Wood requires u,v >= slope*t.
-- Fold the four signs and sort so u is always the first active constraint.
local function crownDistance(p,x,y,z,d,nx,ny,nz)
	local c,s,h = p.groove,p.slope,z-p.base
	if d>=0 then
		-- The nearest point on the full block is still present.
		local g = s*(h-d*nz)
		if abs(abs(x-d*nx)-c)>=g and abs(abs(y-d*ny)-c)>=g then return d,nx,ny,nz end
	elseif h<=d then return d,nx,ny,nz end
	local u,v = abs(abs(x)-c), abs(abs(y)-c)
	local swap = u>v
	if swap then x,y,u,v=y,x,v,u end
	local sx = (x<0 and -1 or 1)*(abs(x)<c and 1 or -1)
	local sy = (y<0 and -1 or 1)*(abs(y)<c and 1 or -1)
	if d<=0 and u>=s*h then
		-- From inside the nearest exit is the original block or one
		-- of the grooves. Below a valley the nearest cut may be its root.
		local q,a,b
		if h+s*u<0 then
			q = -sqrt(u*u+h*h)
			a,b = -sx*u/q,h/q
		else
			local scale = 1/sqrt(1+s*s)
			q,a,b = (s*h-u)*scale,sx*scale,s*scale
		end
		if q<=d then return d,nx,ny,nz end
		if swap then return q,0,a,b end
		return q,a,0,b
	end
	local q,a,b,f = ramp(p,h,u,v,sx,sy,y)
	if q==0 then return d,nx,ny,nz end
	if swap then return q,b,a,f end
	return q,a,b,f
end

-- Extreme point of one tooth facing a flat disk. i,j select the tooth,
-- sx,sy the corner on a tie. Rising along each cut retreats by 'slope'
-- horizontally per unit height. On exterior edges include the end roll.
function piece.tip(p,i,j,x,y,z,sx,sy)
	local ex,ey = i==sx,j==sy
	local u,v = abs(x),abs(y)
	local rise = z-p.slope*((ex and 0 or u)+(ey and 0 or v))
	if rise<=0 then return nil end
	local a,b,h = p.a-p.e,p.a-p.e,p.h
	if ex and ey then
		local l = sqrt(u*u+v*v)
		if l==0 then
			a = p.a-p.r+(p.r-p.e)*sqrt(0.5)
			b = a
		else
			local d = p.e+(p.r-p.e)/l
			a,b,h = p.a-p.r+u*d,p.a-p.r+v*d,p.h-p.e+z*p.e
		end
	elseif ex or ey then
		local side = ex and u or v
		local q = p.e/sqrt(side*side+rise*rise)
		h = p.h-p.e+q*rise
		if ex then a=a+q*side else b=b+q*side end
	end
	local g = p.slope*(h-p.base)
	if not ex then a = (i==0 and p.groove or -p.groove)-g end
	if not ey then b = (j==0 and p.groove or -p.groove)-g end
	return sx*a,sy*b,h
end

function piece.distance(b, x, y, z)
	local r, e = b.sideRadius or 0, b.endRadius or 0
	if b.crown and z>b.crown.base-b.hx then
		return crownDistance(b.crown,x,y,z,distance(x, y, z, b.hx-r, b.hy-r, b.hz-e, r-e, e))
	end
	return distance(x, y, z, b.hx-r, b.hy-r, b.hz-e, r-e, e)
end

-- A segment crossing the crown can have several local minima. On each
-- side of a saw centre we have a single convex tooth above the block.
-- Split at every centre crossing and keep the best witness, including
-- endpoints. No temporary lists in the collision path.
local function nextCut(x,u,c,lo,hi)
	if u~=0 then
		local a,b = (-c-x)/u,(c-x)/u
		if a>lo and a<hi then hi=a end
		if b>lo and b<hi then hi=b end
	end
	return hi
end
local function crownNearest(b,x,y,z,ux,uy,uz,lo,hi)
	local c = b.crown.groove
	local best,t,a,v,w = math.huge
	repeat
		local stop = nextCut(x,ux,c,lo,nextCut(y,uy,c,lo,hi))
		local l,r = lo,stop
		for i=1,20 do
			local s = i==1 and l or i==2 and r or (l+r)/2
			local d,dx,dy,dz = piece.distance(b,x+s*ux,y+s*uy,z+s*uz)
			if d<best then best,t,a,v,w=d,s,dx,dy,dz end
			-- Exactly on a saw centre either adjacent normal is valid.
			-- Only an interior point can choose which half to discard.
			if i>2 then
				local slope = dx*ux+dy*uy+dz*uz
				if slope==0 then break end
				if slope<0 then l=s else r=s end
			end
		end
		lo = stop
	until lo>=hi
	return t,best,a,v,w
end

-- Minimum along p + t*u, t in [lo,hi]. Return t, distance and normal
-- together so contact generation needs no second surface query. Hold the
-- inset dimensions fixed through the search. A convex distance
-- field has monotone directional derivative. For a baton the interval is
-- at most 300 mm, so 17 halvings localise a change in slope within 3 µm.
function piece.nearest(b, x, y, z, ux, uy, uz, lo, hi, bracketed)
	if b.crown and math.max(z+lo*uz,z+hi*uz)>b.crown.base-b.hx then
		return crownNearest(b,x,y,z,ux,uy,uz,lo,hi)
	end
	local r, e = b.sideRadius or 0, b.endRadius or 0
	local hx, hy, hz, dr = b.hx-r, b.hy-r, b.hz-e, r-e
	-- roundcontact.edge may have tested both of these exact points.
	local d, a, c, f
	if not bracketed then
		d, a, c, f = distance(x+lo*ux, y+lo*uy, z+lo*uz, hx, hy, hz, dr, e)
		if a*ux + c*uy + f*uz >= 0 then return lo,d,a,c,f end
		d, a, c, f = distance(x+hi*ux, y+hi*uy, z+hi*uz, hx, hy, hz, dr, e)
		if a*ux + c*uy + f*uz <= 0 then return hi,d,a,c,f end
	end
	for _ = 1, 17 do
		local t = (lo + hi) / 2
		d, a, c, f = distance(x+t*ux, y+t*uy, z+t*uz, hx, hy, hz, dr, e)
		local slope = a*ux + c*uy + f*uz
		-- A parallel segment has many equally near points. Preserve its
		-- witness when a rigid rotation only adds roundoff to the slope.
		if abs(slope) < 1e-14 then return t,d,a,c,f end
		if slope < 0 then lo = t else hi = t end
	end
	local t = (lo + hi) / 2
	return t, distance(x+t*ux, y+t*uy, z+t*uz, hx, hy, hz, dr, e)
end

-- Boundary of the rounded rectangle at a given distance from the end.
-- Start at the first quadrant, then go counterclockwise. Preserve exact
-- flat face tangencies, including under the single-precision core.
piece.segments = 6
function piece.ring(b, inset)
	local r, n = b.sideRadius, piece.segments
	local points = {}
	for q = 0, 3 do
		local x = (q == 0 or q == 3) and (b.hx-r) or -(b.hx-r)
		local y = q < 2 and (b.hy-r) or -(b.hy-r)
		for i = 0, n do
			local t = i * math.pi / (2*n)
			local a, c = i == n and 0 or math.cos(t), i == n and 1 or math.sin(t)
			for _ = 1, q do a, c = -c, a end
			points[#points+1] = { x + (r-inset)*a, y + (r-inset)*c, a, c }
		end
	end
	return points
end

tw.piece = piece
