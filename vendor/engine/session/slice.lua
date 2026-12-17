-- Long computations in budgeted slices (docs/SESSION.md "Sliced throws"). Pure Lua 5.4.
--
-- A throw is computed whole at release (session/throw: the world run to rest), and a
-- shared match's checked throw, the computer's turn, a rebuild and a replay's rest compute
-- one or many throws at once. Each of them can instead run as a job: a coroutine that does
-- exactly the work the call does, in the same order, and yields only between physics steps
-- (and between a few other units: the computer's choices, the actions of a rebuild, the
-- releases a forged throw's check tries, the bodies of a recording). Each slice runs until
-- its budget is spent: milliseconds on the host's clock (`__kubbClock`, as
-- session/neighbours reads it) or a count of steps. Slicing changes when the work happens,
-- never what is computed: the same world steps run in the same order whatever the budgets
-- (core/playback.advance stops only between steps, and always takes at least one), so the
-- recording, the result, the snapshot and the hash are the unsliced path's.
--
--   local J = slice.new(kind, fn)    a job of fn (run in its coroutine; its return values
--                                    are the job's result)
--   slice.resume(J, budget)          one slice: budget = { budgetMs } | { steps } | "all";
--                                    returns J.done
--   slice.rest(pb)                   in place of playback.finish(pb): the world to rest,
--                                    yielding when the slice is spent (outside a job, it is
--                                    playback.finish)
--   slice.point(cost)                a unit boundary other than a step: yields when spent
--   slice.running()                  the job whose coroutine runs now, or nil
--
-- The hot path makes no tables or closures per step: the clocks are made once a job,
-- the budget's table once a slice.
import "core/tw"
import "core/playback"

local playback = tw.playback
local create, resume, yield, status, isyieldable = coroutine.create, coroutine.resume, coroutine.yield,
	coroutine.status, coroutine.isyieldable
local huge = math.huge

local slice = {}

-- The budget a call gives a slice when it names none (budgetMs, with the host's clock;
-- without it, steps).
slice.tune = {
	budgetMs = 4,   -- ms a slice (a quarter of a 60 Hz frame)
	steps = 64,     -- physics steps a slice with no clock (about 1 to 4 ms under wasmoon)
}

local current = nil  -- the job being resumed now

function slice.running() return current end

-- The host's clock (milliseconds), as session/neighbours reads it.
local function hostClock()
	local c = rawget(_G, "__kubbClock")
	return type(c) == "function" and c or nil
end
slice.hostClock = hostClock

local function zero() return 0 end

-- A job: { kind, done, result (a table of the values fn returned), steps, slices, worstMs,
-- totalMs, units }.
function slice.new(kind, fn)
	local J = {
		kind = kind, co = create(fn), done = false, result = nil,
		steps = 0, slices = 0, units = 0, worstMs = 0, totalMs = 0,
		B = nil,
	}
	-- the counting clock: playback.advance reads its clock once before its first step and
	-- once after every step, so a budget of n "seconds" on it is n steps (at least one)
	local n = 0
	J.countClock = function() n = n + 1; return n end
	return J
end

-- The budget of one slice. b: { budgetMs = n } (the host's clock; with none, the steps
-- the default gives), { steps = n }, "all" (to the end, no clock), or nil (the default).
local function budgetOf(J, b)
	local B = J.B or {}
	J.B = B
	B.done, B.clock, B.secClock, B.deadline, B.left, B.all = 0, nil, nil, nil, nil, false
	if b == "all" then
		B.all = true
		return B
	end
	if type(b) ~= "table" then b = {} end
	local ms = b.budgetMs
	local steps = b.steps
	if type(steps) == "number" and steps == steps then
		B.left = steps < 0 and 0 or math.floor(steps)
		return B
	end
	local c = hostClock()
	if c and (ms == nil or (type(ms) == "number" and ms == ms)) then
		ms = ms or slice.tune.budgetMs
		if ms < 0 then ms = 0 end
		B.clock = c
		if not J.secClock then J.secClock = function() return c() * 0.001 end end
		B.secClock = J.secClock
		B.deadline = c() + ms
		return B
	end
	B.left = slice.tune.steps
	return B
end

-- One slice of job J. Returns J.done. An error in the job is raised here (the job is done).
function slice.resume(J, b)
	assert(not J.done, "slice: the job is done")
	assert(current == nil, "slice: a job is already running")
	local B = budgetOf(J, b)
	local c = hostClock()
	local t0 = c and c()
	current = J
	local ok, r = resume(J.co)
	current = nil
	J.slices = J.slices + 1
	if t0 then
		local d = c() - t0
		J.totalMs = J.totalMs + d
		if d > J.worstMs then J.worstMs = d end
	end
	B.all = false
	if not ok then
		J.done, J.failed = true, true
		error(r, 0)
	end
	if status(J.co) == "dead" then
		J.done, J.result = true, r
	end
	return J.done
end

-- Is the slice spent (time or count)?
local function spent(B)
	if B.all then return false end
	if B.left then return B.left <= 0 end
	return B.clock() >= B.deadline
end

-- A unit boundary that is not a physics step (a choice, an action, a release tried, a
-- recording's body): the job yields here when its slice is spent and it has done
-- something in it. cost: what the unit counts as against a count of steps (1).
function slice.point(cost)
	local J = current
	if not J or not isyieldable() then return end
	local B = J.B
	if B.done > 0 and spent(B) then
		yield()
		B = J.B
	end
	B.done = B.done + 1
	J.units = J.units + 1
	if B.left then B.left = B.left - (cost or 1) end
end

-- The world of playback pb to rest, as playback.finish does, but in the job's slices:
-- playback.advance as far as the slice's budget goes, then a yield, until it is done.
-- Outside a job (or where the job cannot yield) it is playback.finish.
function slice.rest(pb)
	local J = current
	if not J or not isyieldable() then return playback.finish(pb) end
	while not pb.done do
		local B = J.B
		if B.done > 0 and spent(B) then
			yield()
			B = J.B
		end
		local n
		if B.all then
			n = playback.advance(pb, huge, zero)
		elseif B.left then
			n = playback.advance(pb, B.left, J.countClock)
			B.left = B.left - n
		else
			n = playback.advance(pb, (B.deadline - B.clock()) * 0.001, B.secClock)
		end
		B.done = B.done + n
		J.steps = J.steps + n
		-- On a clock playback.advance stops just before the deadline
		-- when another step like the last one would run past it. Give
		-- that time back to the host instead of starting one more step.
		if B.clock and not pb.done then yield() end
	end
	return pb
end

-- A job's figures for a client: { kind, done, steps, slices, worstMs, totalMs }.
function slice.status(J)
	return { kind = J.kind, done = J.done, steps = J.steps, slices = J.slices, units = J.units,
		worstMs = J.worstMs, totalMs = J.totalMs }
end

tw.web = tw.web or {}
tw.web.slice = slice
