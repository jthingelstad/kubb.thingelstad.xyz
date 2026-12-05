-- The pitch's painted lines and stakes, as a client draws them (1.13.8; the web's
-- src/render/world.js lineSegments, the reference): so no client types 2.5 or 8 itself.
-- Pure Lua, no playdate.*; nothing in the physics reads it (the physics' own pitch is
-- core/pitch, which this reads).
--
--   field.describe(opts) -> { halfWidth, length, center, lineWidth, stakeRadius,
--     stakeHeight, stakes = { { x, y }, ... }, lines = { { x0, y0, x1, y1 }, ... } }
--   opts (all optional): advantageY (m: the advantage line, dashed), kidY (m: a Kid
--   match's line, dotted, when it is not the advantage line)
--
-- World metres: x across (-halfWidth to halfWidth), y downfield (0 Team A's baseline,
-- length Team B's). Each line runs along an axis, its middle on the segment, lineWidth
-- across: the sidelines, the baselines, the centre line dashed, then the advantage and
-- Kid lines when there are any.
import "core/tw"
import "core/pitch"

local field = {
	lineWidth = 0.012, -- m on the ground
	dash = 0.24, dashGap = 0.16, -- the centre line: 6 on, 4 off
	advDash = 0.1, -- the advantage line: 2 on, 2 off
	kidDot = 0.05, kidGap = 0.09, -- the Kid line: short dots
}

local min = math.min

function field.describe(opts)
	opts = opts or {}
	local P = tw.pitch
	local w, L = P.halfWidth, P.length
	local lines = {}
	local function line(x0, y0, x1, y1) lines[#lines + 1] = { x0, y0, x1, y1 } end
	line(-w, 0, -w, L)
	line(w, 0, w, L)
	line(-w, 0, w, 0)
	line(-w, L, w, L)
	local function dashed(y, on, off)
		local x = -w
		while x < w do
			line(x, y, min(w, x + on), y)
			x = x + on + off
		end
	end
	dashed(P.center, field.dash, field.dashGap)
	if opts.advantageY then dashed(opts.advantageY, field.advDash, field.advDash) end
	if opts.kidY and opts.kidY ~= opts.advantageY then dashed(opts.kidY, field.kidDot, field.kidGap) end
	local stakes = {}
	for i, s in ipairs(P.stakes) do stakes[i] = { x = s.x, y = s.y } end
	return {
		halfWidth = w, length = L, center = P.center, lineWidth = field.lineWidth,
		stakeRadius = P.stakeRadius, stakeHeight = tw.world and tw.world.tune.stakeHeight or 0.15,
		stakes = stakes, lines = lines,
	}
end

tw.field = field
