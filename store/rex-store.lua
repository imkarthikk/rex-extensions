-- rex-store: a pane that lists Rex extensions and installs them. Load from init.lua:
--   dofile("/path/to/store/rex-store.lua"); rex.bind("cmd+shift+e", "rex_store")
local LABEL = "rex-store"
local here = debug.getinfo(1, "S").source:gsub("^@", ""):match("^(.*)/[^/]*$") or "."

rex.action({
  name = "rex_store",
  title = "Extension Store",
  description = "Browse, install and remove Rex extensions.",
  category = "store",
  keywords = "extensions store plugins install",
  run = function(ctx)
    -- shortcut: a split beside the focused pane, not a tab-wide strip; fine for a list.
    local view = rex.call("session.view", { session_id = ctx.session_id })
    for _, w in ipairs(view.windows or {}) do
      for _, l in ipairs(w.layers or {}) do
        for _, b in ipairs(l.blocks or {}) do
          if b.label == LABEL then
            rex.call("block.close", { session_id = ctx.session_id, block_id = b.block_id })
            return { closed = true }
          end
        end
      end
    end
    rex.call("session.new_split", {
      session_id = ctx.session_id,
      anchor_id = ctx.block_id,
      direction = "horizontal",
      side = "after",
      ratio = 0.5,
      layout = { block = { flavor = "com.superlogical.terminal.shell", label = LABEL,
        options = { command = { "node", here .. "/store.js" }, cwd = "" } } },
    })
    return { opened = true }
  end,
})
