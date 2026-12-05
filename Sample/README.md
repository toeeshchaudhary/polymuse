# Polymuse sample project

- `modules/python-analytics`: statistics in plain Python.
- `modules/typescript-transforms`: risk scoring and formatting in plain TypeScript.
- `workflows/`: graphs that wire them together.

Each module is hosted by its own Graftcode Gateway, started by Polymuse. Edit a file
and save: the Gateway restarts and its functions are re-discovered as nodes.

## Add a node by hand

1. Create a module with **New module** (`Ctrl+Shift+N`) or open an existing one.
2. Add a public static method with typed parameters. Lists and objects cross the
   Gateway as JSON text, so accept them as strings and parse them.
3. Save. Polymuse builds the module, restarts its Gateway and refreshes the
   function library.
4. Drag the new function onto the canvas and run.

No endpoint, schema or registration file is involved. See `docs/CREATING-NODES.md`
in the Polymuse repository for every manual route, including connecting an existing
MCP server and editing workflow JSON.
