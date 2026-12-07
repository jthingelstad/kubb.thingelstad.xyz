-- FNV-1a over the bytes of a snapshot or the generated names catalogue.
import "core/tw"

tw.web = tw.web or {}
function tw.web.fnv(text)
	local h = 0x811c9dc5
	for i = 1, #text do
		h = ((h ~ text:byte(i)) * 0x01000193) & 0xffffffff
	end
	return string.format("%08x", h)
end
