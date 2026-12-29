"""How much disk space Divine Pulse uses, part by part and run by run (Settings → Storage). Read only: nothing here
removes anything."""

from __future__ import annotations

from pydantic import BaseModel


class StoragePart(BaseModel):
    """One kind of data in the data folder ("Recorded battles", "Game save backups"), with what it holds."""

    id: str
    label: str
    bytes: int = 0
    files: int = 0
    note: str = ""


class RunStorage(BaseModel):
    """One run's own files: the run, its recorded battles, and battles it set aside."""

    run_id: str
    name: str
    run_bytes: int = 0
    battles_bytes: int = 0
    set_aside_bytes: int = 0


class StorageReport(BaseModel):
    folder: str
    total: int
    parts: list[StoragePart]
    runs: list[RunStorage]
