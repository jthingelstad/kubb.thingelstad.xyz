-- The watch cameras under the session's name (1.13.2): since 1.13.3 they are core/watch.lua
-- (`tw.watch`), which the Playdate vendors with the rest of the core. Nothing else here.
import "core/tw"
import "core/watch"

tw.web = tw.web or {}
tw.web.watch = tw.watch
