"""Approval policy for computer actions. It is checked when an action executes, not only in model schemas."""

from __future__ import annotations

import re

# Apps that open without approval: common, and launched without arguments.
SAFE_APPS = frozenset(
    {"notepad", "calculator", "calc", "explorer", "word", "excel", "powerpoint", "chrome", "edge", "vscode"}
)
# Keys that only move focus, select or copy, so they cannot submit or change anything on their own.
SAFE_KEYS = frozenset({"TAB", "SHIFT+TAB", "ESC", "CTRL+A", "CTRL+C", "CTRL+F", "UP", "DOWN", "LEFT", "RIGHT"})
SENSITIVE = re.compile(
    r"\b(send|submit|buy|purchase|pay|checkout|delete|remove|erase|publish|post|transfer|install|"
    r"uninstall|sign|confirm|approve|accept|save|apply|reset|allow|enable|disable|run|execute)\b",
    re.IGNORECASE,
)
NAVIGATION = re.compile(
    r"^(open(?: menu)?|close menu|menu|back|next|previous|search|find|cancel|expand|collapse|"
    r"file|edit|view|help|more(?: options)?|settings|home|new tab|refresh)$",
    re.IGNORECASE,
)
EDITABLE_ROLES = frozenset({"textbox", "searchbox", "edit", "combobox"})


def validate_args(spec, args: dict) -> None:
    """Reject unknown, missing or ill-typed arguments before anything else looks at them."""
    props = spec.parameters["properties"]
    if set(args) - set(props) or any(k not in args for k in spec.parameters["required"]):
        raise ValueError("Missing or unknown tool arguments")
    for key, value in args.items():
        p = props[key]
        if p["type"] == "string" and (not isinstance(value, str) or len(value) > p.get("maxLength", 4000)):
            raise ValueError(f"Invalid {key}")
        if p["type"] == "integer" and (not isinstance(value, int) or isinstance(value, bool)):
            raise ValueError(f"Invalid {key}")
        if "enum" in p and value not in p["enum"]:
            raise ValueError(f"Invalid {key}")


def needs_approval(name: str, args: dict, element: dict | None = None) -> bool:
    """Whether the user must approve this call. ``element`` is the freshly validated target control, if any."""
    if name in {"run_python", "run_command"}:
        return True
    if name == "desktop_launch":
        return args["app"].lower() not in SAFE_APPS
    if name not in {"browser_action", "desktop_action"}:
        return False
    action = args["action"]
    if action == "scroll":
        return False
    if action == "hotkey":
        return args.get("keys", "").upper() not in SAFE_KEYS
    if action == "click_coordinate" or not element:
        return True
    label = str(element.get("name", ""))
    if element.get("password"):
        raise ValueError("Enter passwords yourself")
    if action in {"fill", "type"}:
        # Only inspected editable controls qualify as preparation.
        return str(element.get("role", "")).lower() not in EDITABLE_ROLES
    if SENSITIVE.search(label) or element.get("submit"):
        return True
    if str(element.get("role", "")).lower() in {"link", "tab", "tabitem", "treeitem"}:
        return False
    return not bool(NAVIGATION.fullmatch(label.strip()))
