"""Tool schemas for Windows desktop control, shared by every mode that can use the desktop."""

from __future__ import annotations

from orqis_core.tools.registry import ToolSpec, _obj

S = {"type": "string"}
I = {"type": "integer"}
# Arguments shared by desktop_action and browser_action.
COMMON = {"snapshot_id": S, "element_id": S, "text": {**S, "maxLength": 4000}, "x": I, "y": I, "amount": I, "keys": S}

DESKTOP = {
    s.name: s
    for s in [
        ToolSpec(
            "desktop_apps", "desktop", "List registered Windows applications and their executable names.", _obj({}, [])
        ),
        ToolSpec("desktop_windows", "desktop", "List visible Windows application windows.", _obj({}, [])),
        ToolSpec(
            "desktop_launch",
            "desktop",
            "Launch one application without arguments, e.g. notepad or calculator.",
            _obj({"app": S}, ["app"]),
        ),
        ToolSpec(
            "desktop_focus", "desktop", "Focus a visible window by its window_id.", _obj({"window_id": S}, ["window_id"])
        ),
        ToolSpec(
            "desktop_inspect",
            "desktop",
            "Read accessible controls and capture a window screenshot. "
            "If no accessible control matches, use click_coordinate on this screenshot.",
            _obj({"window_id": S}, ["window_id"]),
        ),
        ToolSpec(
            "desktop_action",
            "desktop",
            "Act on a fresh window snapshot. type replaces an editable field. "
            "Coordinates are pixels of the screenshot. Supported hotkeys: TAB, SHIFT+TAB, ENTER, ESC, CTRL+A/C/F/S, arrows.",
            _obj(
                {
                    **COMMON,
                    "window_id": S,
                    "action": {**S, "enum": ["click", "type", "scroll", "hotkey", "click_coordinate"]},
                },
                ["window_id", "snapshot_id", "action"],
            ),
        ),
    ]
}
