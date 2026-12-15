"""The shared desktop controller: one owner at a time, actions only on that owner's latest observation."""

from __future__ import annotations

import pytest
from orqis_core.computer.controller import ComputerController, DesktopBusy


class FakeWorker:
    def __init__(self) -> None:
        self.calls: list[tuple[str, dict]] = []
        self.stopped = False

    async def call(self, op, args=None, timeout=30):
        self.calls.append((op, args or {}))
        if op == "inspect":
            return {"snapshot_id": "snap", "controls": [{"element_id": "1", "name": "OK", "role": "Button"}]}
        if op == "validate":
            return {"name": "OK", "role": "Button", "password": False}
        return {"message": "done"}

    async def stop(self):
        self.stopped = True


def controller():
    return ComputerController(FakeWorker(), protected=lambda: [1])


ACTION = {"window_id": "7", "snapshot_id": "snap", "action": "click", "element_id": "1"}


async def test_actions_need_the_owners_latest_observation_of_that_window():
    c = controller()
    with pytest.raises(ValueError, match="Inspect"):
        await c.check_action(ACTION, "a")
    await c.run("desktop_inspect", {"window_id": "7"}, "a")
    assert await c.check_action(ACTION, "a") == {"name": "OK", "role": "Button", "password": False}
    with pytest.raises(ValueError, match="Inspect"):
        await c.check_action({**ACTION, "window_id": "8"}, "a")
    c.release("a")
    # Another task cannot act on what this one observed.
    with pytest.raises(ValueError, match="Inspect"):
        await c.check_action(ACTION, "b")
    await c.run("desktop_action", ACTION, "a")
    with pytest.raises(ValueError, match="Inspect"):
        await c.check_action(ACTION, "a")


async def test_one_owner_drives_the_desktop_at_a_time():
    c = controller()
    await c.run("desktop_windows", {}, "a")
    assert ("list", {}) in c.worker.calls
    assert ("configure", {"protected_pids": [1]}) in c.worker.calls
    with pytest.raises(DesktopBusy):
        await c.run("desktop_windows", {}, "b")
    c.release("b")  # a stranger cannot end the claim
    assert c.owner == "a"
    c.release("a")
    await c.run("desktop_windows", {}, "b")
    assert c.owner == "b"


async def test_clearing_for_one_owner_keeps_another_owners_observation():
    c = controller()
    await c.run("desktop_inspect", {"window_id": "7"}, "a")
    c.clear("b")
    assert c.snapshots
    c.clear("a")
    assert not c.snapshots


async def test_stop_kills_the_worker_and_forgets_everything():
    c = controller()
    await c.run("desktop_inspect", {"window_id": "7"}, "a")
    await c.stop()
    assert c.worker.stopped and not c.snapshots and c.owner is None

