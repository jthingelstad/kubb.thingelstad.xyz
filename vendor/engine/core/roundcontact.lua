-- Contact for the rounded block. The ground support is analytic. For two
-- blocks, sweep a ball along each generator of the inset surfaces in each
-- direction against the other block's analytic distance field. A transverse
-- crossing can be deepest in the middle of an edge even when both ends miss.
-- Six intervals per quadrant bound the sagitta of the 4.5 mm inset curve
-- by 0.039 mm. No faceted ground supports. Scratch is reused between pairs.
import "core/piece"
local piece = tw.piece
local sqrt = math.sqrt
local contact = {}

-- Support of each corner's own quarter of the rounded end. Sharing
-- the lowest disk offset between all four corners moves the uphill
-- foot *inward* whenever an upright piece leans even by roundoff.
-- Near vertical the outward direction of an arc is undetermined.
-- Resolve its diagonal continuously until the drop across the side
-- radius exceeds one micron. The low octant's chosen radius points
-- into the downhill quadrant. Its support error is thus at most the
-- inset loss (r-e)*xy plus the end return e*(1-|r33|) <= e*xy.
-- Outside that narrow band the lowest point is exact.
local function arc(u,v,w,r,e,flat)
	-- Horizontal and vertical components of down in this octant.
	-- Stay on its outward arc even when this is the high side.
	local x,y = math.max(0,u),math.max(0,v)
	local bias = math.max(0,flat-sqrt(x*x+y*y))
	x,y = x+bias,y+bias
	local inv = 1/sqrt(x*x+y*y)
	x,y = x*inv,y*inv
	-- On that radius take the lowest point of the end roundover.
	local radial,axial = math.max(0,u*x+v*y),math.max(0,w)
	if radial==0 and axial==0 then axial=1 end
	local scale = e/sqrt(radial*radial+axial*axial)
	local arm = r-e+radial*scale
	return arm*x,arm*y,scale*axial
end

function contact.ground(C, b, margin, sx, sy, sz)
	local r, e = b.sideRadius, b.endRadius
	local hx, hy, hz = b.hx-r, b.hy-r, b.hz-e
	local a, c = b.r31, b.r32
	local xy, flat = sqrt(a*a+c*c), 1e-6 / r
	local dx,dy = 0,0
	if xy>=flat then dx,dy = -(r-e)*a/xy,-(r-e)*c/xy end
	for k = 1, 8 do
		local u,v,w = -sx[k]*a,-sy[k]*c,-sz[k]*b.r33
		-- Cheap lower bound using the full disk and ball.
		if b.z-hx*u-hy*v-hz*w-(r-e)*xy-e < margin then
			local x,y,z = sx[k]*hx+dx,sy[k]*hy+dy,sz[k]*hz
			local gap = b.z + a*x + c*y + b.r33*z - e
			-- Preserve the analytic support and its arithmetic for
			-- all resolved approaches. Other points may only be
			-- needed as the face rocks onto the rest of the foot.
			if xy<flat or u<0 or v<0 or w<0 then
				local ax,ay,az = arc(u,v,w,r,e,flat)
				x,y,z = sx[k]*(hx+ax),sy[k]*(hy+ay),sz[k]*(hz+az)
				gap = b.z + a*x + c*y + b.r33*z
			end
			if gap < margin then
				local i = C.n + 1
				C.n = i
				C.A[i], C.B[i], C.slot[i] = b, false, k
				C.px[i] = b.x + b.r11*x + b.r12*y + b.r13*z
				C.py[i] = b.y + b.r21*x + b.r22*y + b.r23*z
				C.pz[i], C.sep[i] = gap, gap
				C.nx[i], C.ny[i], C.nz[i] = 0, 0, 1
			end
		end
	end
end

-- Points in the other block's coordinates. A rectangular fixture has no
-- rounding. Use the same distance function with zero radii.
local X,Y,Z,D,U,V,W = {},{},{},{},{},{},{}
local PX,PY,PZ,NX,NY,NZ,G,F = {},{},{},{},{},{},{},{}
local count, deepest = 0, 0
-- The final patch can only shrink as deeper points arrive. Once a
-- candidate lies outside that band it cannot become a support later.
local band <const> = 0.00015
local function searchLimit(margin)
	if count == 0 then return margin end
	return math.min(margin, G[deepest] + band + 1e-6)
end
local function candidate(B, x,y,z, gap, u,v,w, radius, feature, sign)
	if count > 0 and gap > G[deepest] + band then return end
	local nx = B.r11*u+B.r12*v+B.r13*w
	local ny = B.r21*u+B.r22*v+B.r23*w
	local nz = B.r31*u+B.r32*v+B.r33*w
	local i = count + 1
	count = i
	-- Retain feature order on ties, including roundoff after rotating
	-- the bodies. Depth is in metres, spread below in square metres.
	if i == 1 or gap < G[deepest] - 1e-12 then deepest = i end
	-- The solver takes P on A, then P - gap*N on B. When testing
	-- B into A, go from the sampled ball all the way to A instead.
	local t = sign == 1 and radius or radius + gap
	PX[i] = B.x+B.r11*x+B.r12*y+B.r13*z - t*nx
	PY[i] = B.y+B.r21*x+B.r22*y+B.r23*z - t*ny
	PZ[i] = B.z+B.r31*x+B.r32*y+B.r33*z - t*nz
	NX[i],NY[i],NZ[i],G[i],F[i] = sign*nx,sign*ny,sign*nz,gap,feature
end

local function edge(i,j,B,margin,r,feature,sign,prune)
	local x,y,z = X[i],Y[i],Z[i]
	local u,v,w = X[j]-x,Y[j]-y,Z[j]-z
	local bracketed = false
	if not B.crown or math.max(z,Z[j])<=B.crown.base-B.hx then
		-- Endpoint tangents bound a convex surface, but a line across
		-- the saw cuts can have more than one minimum.
		local a = u*U[i]+v*V[i]+w*W[i]
		if a >= -1e-12 or D[i]+a >= margin then return end
		local b = u*U[j]+v*V[j]+w*W[j]
		if b <= 1e-12 or D[j]-b >= margin then return end
		if prune then
			-- Edges already visited can tighten the contact band further.
			margin = searchLimit(margin)
			if b*(D[i]-margin) - a*(D[j]-b-margin) > 1e-6*(b-a) then return end
			-- Reuse the endpoint normals only when reconstructing the far
			-- endpoint introduces no rounding at a face or corner.
			bracketed = x+u==X[j] and y+v==Y[j] and z+w==Z[j]
		end
	end
	local t,d,nx,ny,nz = piece.nearest(B,x,y,z,u,v,w,0,1,bracketed)
	x,y,z = x+t*u, y+t*v, z+t*w
	if d-r < margin then candidate(B,x,y,z,d-r,nx,ny,nz,r,feature,sign) end
end

-- The uncut top ring would span air between the tips. Test the exposed
-- edges and creases instead. Most pairs are far below the crown.
local function crown(A,B,ax,ay,az,margin,base,sign)
	local x,y,z = A.r13,A.r23,A.r33
	local reach = piece.extent(B,x*B.r11+y*B.r21+z*B.r31,
		x*B.r12+y*B.r22+z*B.r32,x*B.r13+y*B.r23+z*B.r33)
	if ax*x+ay*y+az*z+A.crown.base>reach+margin then return end
	local lines = A.crown.edges
	for i=1,#lines do
		local s = lines[i]
		local dx = ax+A.r11*s[1]+A.r12*s[2]+A.r13*s[3]
		local dy = ay+A.r21*s[1]+A.r22*s[2]+A.r23*s[3]
		local dz = az+A.r31*s[1]+A.r32*s[2]+A.r33*s[3]
		local a,b,c = s[4]-s[1],s[5]-s[2],s[6]-s[3]
		local u,v,w = A.r11*a+A.r12*b+A.r13*c,A.r21*a+A.r22*b+A.r23*c,A.r31*a+A.r32*b+A.r33*c
		local px,py,pz = B.r11*dx+B.r21*dy+B.r31*dz,B.r12*dx+B.r22*dy+B.r32*dz,B.r13*dx+B.r23*dy+B.r33*dz
		local vx,vy,vz = B.r11*u+B.r21*v+B.r31*w,B.r12*u+B.r22*v+B.r32*w,B.r13*u+B.r23*v+B.r33*w
		local limit = searchLimit(margin)
		if math.abs(px+vx/2)<=B.hx+limit+math.abs(vx)/2 and math.abs(py+vy/2)<=B.hy+limit+math.abs(vy)/2
			and math.abs(pz+vz/2)<=B.hz+limit+math.abs(vz)/2 then
			local t,d,nx,ny,nz = piece.nearest(B,px,py,pz,vx,vy,vz,0,1)
			if d<margin then candidate(B,px+t*vx,py+t*vy,pz+t*vz,d,nx,ny,nz,0,base+i,sign) end
		end
	end
end

local function sample(A,B,margin,base,sign,overlap,nx,ny,nz,shift)
	local ring, r = A.ring, A.endRadius or 0
	local n = ring and #ring or 4
	local h = A.hz-r
	local ax,ay,az = A.x-B.x,A.y-B.y,A.z-B.z
	if shift then ax,ay,az = ax+shift*nx,ay+shift*ny,az+shift*nz end
	-- Project the centres of the generating balls onto the separating
	-- axis. The projection varies linearly along a generator. Its entire
	-- length is clear if both endpoints are beyond the supporting plane
	-- plus the search margin and the radius of the ball.
	-- One bit per column of the ring (28 on both blocks). A finer
	-- mesh than fits in a 32-bit mask falls back to the full search.
	local prune = ring and overlap and n<=32
	local low,high = 0,0
	if prune then
		local u = sign*(A.r11*nx+A.r21*ny+A.r31*nz)
		local v = sign*(A.r12*nx+A.r22*ny+A.r32*nz)
		local w = sign*(A.r13*nx+A.r23*ny+A.r33*nz)
		-- overlap is for the enclosing boxes. Remove A's projected
		-- half-width to locate B's support plane relative to A. Leave
		-- a micrometre of slack for roundoff at the margin.
		local limit = overlap+searchLimit(margin)+r+1e-6
			- A.hx*math.abs(u)-A.hy*math.abs(v)-A.hz*math.abs(w)
		local mid = h*w
		for i = 1,n do
			local p = ring[i]
			local d = p[1]*u+p[2]*v-limit
			local bit = 1 << (i-1)
			if d <= mid then low = low | bit end
			if d <= -mid then high = high | bit end
		end
	end
	-- Keep an edge when either endpoint can reach. Circular shifts
	-- connect the last column to the first. Both ends of each retained
	-- edge need a distance, including an otherwise remote neighbour.
	local vertical = low | high
	local bottom = low | (low >> 1) | ((low & 1) << (n-1))
	local top = high | (high >> 1) | ((high & 1) << (n-1))
	local lower = vertical | bottom | (bottom << 1) | ((bottom >> (n-1)) & 1)
	local upper = vertical | top | (top << 1) | ((top >> (n-1)) & 1)
	local points = lower | upper
	local br,be = B.sideRadius or 0,B.endRadius or 0
	local hx,hy,hz,dr = B.hx-br,B.hy-br,B.hz-be,br-be
	local a11,a12,a13,a21,a22,a23,a31,a32,a33 = A.r11,A.r12,A.r13,A.r21,A.r22,A.r23,A.r31,A.r32,A.r33
	local b11,b12,b13,b21,b22,b23,b31,b32,b33 = B.r11,B.r12,B.r13,B.r21,B.r22,B.r23,B.r31,B.r32,B.r33
	for i = 1, n do
		local bit = 1 << (i-1)
		if prune and points & bit == 0 then goto skip end
		local lo,hi = not prune or lower & bit ~= 0, not prune or upper & bit ~= 0
		local x = ring and ring[i][1] or (i < 3 and A.hx or -A.hx)
		local y = ring and ring[i][2] or ((i==2 or i==3) and A.hy or -A.hy)
		local px = ax + a11*x + a12*y
		local py = ay + a21*x + a22*y
		local pz = az + a31*x + a32*y
		for j = lo and i or i+n, hi and i+n or i, n do
			local z = j == i and -h or h
			local dx,dy,dz = px+a13*z, py+a23*z, pz+a33*z
			local u = b11*dx+b21*dy+b31*dz
			local v = b12*dx+b22*dy+b32*dz
			local w = b13*dx+b23*dy+b33*dz
			local d,nx,ny,nz
			if B.crown then d,nx,ny,nz = piece.distance(B,u,v,w)
			else d,nx,ny,nz = piece.blockDistance(u,v,w,hx,hy,hz,dr,be) end
			X[j],Y[j],Z[j],D[j],U[j],V[j],W[j] = u,v,w,d-r,nx,ny,nz
			if d-r < margin then candidate(B,u,v,w,d-r,nx,ny,nz,r,base+j,sign) end
		end
		::skip::
	end
	if prune then margin = searchLimit(margin) end
	for i = 1, n do
		local j = i == n and 1 or i+1
		local bit = 1 << (i-1)
		if not prune or vertical & bit ~= 0 then edge(i,i+n,B,margin,r,base+2*n+i,sign,prune) end
		if not prune or bottom & bit ~= 0 then edge(i,j,B,margin,r,base+3*n+i,sign,prune) end
		if (not A.crown or i%(piece.segments+1)~=0) and (not prune or top & bit ~= 0) then
			edge(i+n,j+n,B,margin,r,base+4*n+i,sign,prune)
		end
	end
	if A.crown then crown(A,B,ax,ay,az,margin,base+5*n,sign) end
end

local function localXYZ(b,x,y,z)
	return b.r11*x+b.r21*y+b.r31*z, b.r12*x+b.r22*y+b.r32*z, b.r13*x+b.r23*y+b.r33*z
end

-- Deep inside B the nearest exit for a ball on A can be a side or the
-- back of B. Its point of contact then lies inside A's own wood. Check
-- the retained patch only, allowing for the chord error of the ring.
local function wrongExit(A,B)
	local cutoff = G[deepest] + band
	for i=1,count do
		local g = G[i]
		if g <= cutoff then
			local x,y,z = PX[i],PY[i],PZ[i]
			if piece.distance(A,localXYZ(A,x-A.x,y-A.y,z-A.z)) < -band
				or piece.distance(B,localXYZ(B,x-g*NX[i]-B.x,y-g*NY[i]-B.y,z-g*NZ[i]-B.z)) < -band then
				return true
			end
		end
	end
	return false
end

local function axis(b,i)
	if i == 1 then return b.r11,b.r21,b.r31 end
	if i == 2 then return b.r12,b.r22,b.r32 end
	return b.r13,b.r23,b.r33
end

-- A separating translation for a bad initial overlap. Test the six
-- face normals and nine edge crosses against the rounded supports.
-- These give an upper bound. Sampling again finds the actual surfaces.
local function separation(A,B)
	local dx,dy,dz = A.x-B.x,A.y-B.y,A.z-B.z
	local best,nx,ny,nz = math.huge
	for i=0,14 do
		local x,y,z
		if i < 6 then
			x,y,z = axis(i < 3 and A or B, i%3+1)
		else
			local u,v,w = axis(A,(i-6)//3+1)
			local a,b,c = axis(B,i%3+1)
			x,y,z = v*c-w*b,w*a-u*c,u*b-v*a
			local l = sqrt(x*x+y*y+z*z)
			if l < 1e-9 then goto parallel end
			x,y,z = x/l,y/l,z/l
		end
		local d = x*dx+y*dy+z*dz
		local depth = piece.extent(A,localXYZ(A,x,y,z)) + piece.extent(B,localXYZ(B,x,y,z)) - math.abs(d)
		if depth <= 0 then return 0 end
		if depth < best then
			if d < 0 then x,y,z = -x,-y,-z end
			best,nx,ny,nz = depth,x,y,z
		end
		::parallel::
	end
	return best,nx,ny,nz
end

-- Sample with A translated to clear B, without moving either body. An
-- original penetrating sample lies within 'shift' of B after this move.
-- Pull the witness on A back by exactly that translation. The vector
-- between it and its mate on B now supplies both the depth and normal.
local function recover(A,B)
	-- Stable order for ties in the separating axes and the patch spread.
	local flip = A.index > B.index
	if A.index == B.index then
		-- A query on two pieces outside a world has no body ordering.
		flip = A.x>B.x or (A.x==B.x and (A.y>B.y or (A.y==B.y and A.z>B.z)))
	end
	if flip then A,B = B,A end
	local shift,nx,ny,nz = separation(A,B)
	-- Leave ordinary contact, including the whole rounded shoulder, alone.
	if shift <= math.max(A.sideRadius or 0,B.sideRadius or 0) then return false end
	count = 0
	sample(A,B,shift,0,1,nil,nx,ny,nz,shift)
	local forward = count
	sample(B,A,shift,512,-1,nil,nx,ny,nz,-shift)
	if count == 0 then return nil end
	local qx,qy,qz = shift*nx,shift*ny,shift*nz
	local cutoff = G[deepest]+band
	for i=1,count do
		local g = G[i]
		if g <= cutoff then
			-- The reverse sample already computed P in A's unshifted frame.
			if i <= forward then PX[i],PY[i],PZ[i] = PX[i]-qx,PY[i]-qy,PZ[i]-qz end
			local x,y,z = qx-g*NX[i],qy-g*NY[i],qz-g*NZ[i]
			local depth = sqrt(x*x+y*y+z*z)
			if not (depth > 1e-12 and depth < math.huge) then return nil end
			NX[i],NY[i],NZ[i],G[i] = x/depth,y/depth,z/depth,-depth
			if G[i]<G[deepest] then deepest=i end
		else
			G[i] = math.huge
		end
	end
	return flip
end

-- Keep the deepest point, then fill the patch from its most distant
-- remaining supports. Avoid clustering impulses on the tessellated arcs.
local spread = {}
local spacing2 <const> = 1e-8 -- (0.1 mm)^2
-- P lies on the first body. Measure patch spacing halfway between
-- the two witnesses so exchanging the bodies does not change which
-- points survive. The solver still takes moments on each surface.
local function midpoint(i)
	local h = 0.5 * G[i]
	return PX[i]-h*NX[i],PY[i]-h*NY[i],PZ[i]-h*NZ[i]
end

function contact.pair(C,A,B,margin,overlap,nx,ny,nz)
	count = 0
	sample(A,B,margin,0,1,overlap,nx,ny,nz)
	sample(B,A,margin,512,-1,overlap,nx,ny,nz)
	if count == 0 then return end
	local flip = false
	if tw.body.tune.recoverContact > 0 and G[deepest] < -math.max(A.endRadius or 0,B.endRadius or 0)
		and wrongExit(A,B) then
		flip = recover(A,B)
		if flip == nil then
			-- No usable translation. Rebuild the original patch in the
			-- shared scratch, before writing any contacts to the solver.
			count = 0
			sample(A,B,margin,0,1,overlap,nx,ny,nz)
			sample(B,A,margin,512,-1,overlap,nx,ny,nz)
			if count == 0 then return end
		end
	end
	local j = deepest
	local cutoff = G[j] + band
	-- A sample can be close to a face while its normal points back
	-- through the other block. For a convex pair the supporting planes
	-- along a valid normal meet within the same depth band. Keep the
	-- primary witness and reject inconsistent extra constraints only.
	-- Neither a carved crown nor a recovered overlap is a convex touch.
	if count > 1 and A.sideRadius and B.sideRadius and not A.crown and not B.crown
		and G[j] >= -math.min(A.endRadius,B.endRadius) then
		local dx,dy,dz = A.x-B.x,A.y-B.y,A.z-B.z
		for i = 1, count do
			if i ~= j and G[i] <= cutoff then
				local x,y,z = NX[i],NY[i],NZ[i]
				local plane = dx*x+dy*y+dz*z - piece.extent(A,localXYZ(A,x,y,z))
					- piece.extent(B,localXYZ(B,x,y,z))
				if G[i] - plane > band then G[i] = math.huge end
			end
		end
	end
	for pass = 1, 4 do
		local k = C.n+1
		C.n = k
		C.A[k],C.B[k],C.slot[k],C.feat[k] = A,B,0,F[j]
		C.px[k],C.py[k],C.pz[k] = PX[j],PY[j],PZ[j]
		C.nx[k],C.ny[k],C.nz[k],C.sep[k] = NX[j],NY[j],NZ[j],G[j]
		if flip then
			C.feat[k] = F[j] ~ 512
			C.px[k],C.py[k],C.pz[k] = PX[j]-G[j]*NX[j],PY[j]-G[j]*NY[j],PZ[j]-G[j]*NZ[j]
			C.nx[k],C.ny[k],C.nz[k] = -NX[j],-NY[j],-NZ[j]
		end
		if pass == 4 then return end
		local nextIndex, best = nil, spacing2
		local ax,ay,az = midpoint(j)
		for i = 1, count do
			if G[i] <= cutoff then
				local x,y,z = midpoint(i)
				x,y,z = x-ax,y-ay,z-az
				local d = x*x+y*y+z*z
				if pass == 1 or d < spread[i] then spread[i] = d end
				if spread[i] > best + 1e-15 then best,nextIndex = spread[i],i end
			end
		end
		if not nextIndex then return end
		-- Both sweeps can see the same endpoint. A slightly shallower
		-- sample of the opposite fillet can be a few microns farther
		-- from the first endpoint and have a different normal. Spread
		-- chooses the region, depth chooses its contact, just as for
		-- the first point. Keep clear of every point already retained.
		local x,y,z = midpoint(nextIndex)
		for i = 1, count do
			local delta = G[i] - G[nextIndex]
			if G[i] <= cutoff and spread[i] > spacing2
				and (delta < -1e-12 or (i < nextIndex and delta <= 1e-12)) then
				local u,v,w = midpoint(i)
				u,v,w = u-x,v-y,w-z
				if u*u+v*v+w*w <= spacing2 then nextIndex = i end
			end
		end
		j = nextIndex
	end
end

tw.roundcontact = contact
