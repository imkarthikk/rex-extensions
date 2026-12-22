# rex-extensions: extensions for the Rex terminal

Extensions for [Rex](https://www.superlogical.com/rex), the terminal multiplexer by Superlogical. Each folder is a Rex extension: a Lua file loaded from `init.lua`, plus the program it runs in a pane.

| Extension | What it does | Shortcut |
| --- | --- | --- |
| [store](store/) | The Rex extension store: browse, search and install community extensions from the [rex-registry](https://github.com/imkarthikk/rex-registry). | `cmd+shift+e` |
| [mcc](mcc/) | Claude Code 5-hour and weekly usage per account (via [mcc](https://github.com/luongnv89/mcc)) and machine stats, in a strip at the bottom of a tab. | `cmd+shift+u` |

## Install the Rex extension store

```sh
npx github:imkarthikk/rex-extensions
```

Or by hand:

```sh
git clone https://github.com/imkarthikk/rex-extensions ~/.config/rex/extensions/imkarthikk-rex-extensions
node ~/.config/rex/extensions/imkarthikk-rex-extensions/store/store.js --setup
```

Press `cmd+shift+e` in Rex. Enter installs or removes, `u` updates to the registry's pinned commit, `s` opens the form to submit your own extension. From a shell: `node store.js --install NAME`, `--remove NAME` or `--update NAME`. Run the tests with `node store/test.js`.

Looking for more Rex plugins? See the [community registry](https://github.com/imkarthikk/rex-registry).

MIT. `mcc` is the usage panel from [luongnv89/rex-extensions](https://github.com/luongnv89/rex-extensions).
