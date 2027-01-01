"""Construct the local backend. This is the only place that assembles all layers."""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path

from . import __version__
from .application.operations import BackendOperations
from .bonuses import BonusTable
from .infrastructure.battle_data import quest_battles
from .infrastructure.builds import BuildStore
from .infrastructure.events import EventBus
from .infrastructure.game_assets_import import GameAssetsImport
from .infrastructure.storage_usage import DataFolderMeter
from .infrastructure.json_files import take_notices
from .infrastructure.companion import Companion
from .infrastructure.launch_with_game import LaunchWithGame
from .gamemem.recorder import BattleRecorder
from .infrastructure.paths import BONUSES_FILE
from .infrastructure.persistence import BattleStore, RunStore
from .infrastructure.runtime_services import MemoryCheck, SystemAdapter
from .infrastructure.route_inference import route_of
from .infrastructure import game_tables
from .infrastructure.save_backups import SaveBackups
from .infrastructure.settings import SettingsStore
from .infrastructure.update_check import UpdateCheck
from .interface.runtime import RuntimeView
from .infrastructure.polling import Scanner


@dataclass
class AppRuntime(RuntimeView):
    events: EventBus
    settings: SettingsStore
    store: RunStore
    battles: BattleStore
    scanner: Scanner
    game_import: GameAssetsImport = field(kw_only=True)
    builds: BuildStore = field(kw_only=True)
    updates: UpdateCheck = field(kw_only=True)
    save_backups: SaveBackups = field(kw_only=True)
    launch_with_game: LaunchWithGame = field(kw_only=True)
    companion: Companion = field(kw_only=True)

    def close(self) -> None:
        try:
            self.save_backups.stop()
            self.scanner.stop()
        finally:
            try:
                self.game_import.close()
            finally:
                self.events.close()


def build_runtime(data_dir: Path, settings: SettingsStore | None = None) -> AppRuntime:
    settings = settings or SettingsStore(data_dir / "settings.json")
    runs = RunStore(data_dir / "runs")
    battles = BattleStore(data_dir / "battles")
    runs.battles = battles
    battles.on_change = runs.refresh_route
    events = EventBus()
    updates = UpdateCheck(__version__, settings, events)
    scanner = Scanner(
        runs,
        settings,
        events,
        BonusTable.load(BONUSES_FILE),
        battles=battles,
        recorder=BattleRecorder(data_dir / "battle-recordings"),
    )
    save_backups = SaveBackups(settings, settings.path.parent / "save-backups")
    launch_with_game = LaunchWithGame(settings)
    operations = BackendOperations(
        runs=runs,
        battles=battles,
        settings=settings,
        events=events,
        scanner=scanner,
        memory_check=MemoryCheck(settings),
        system=SystemAdapter(),
        data_dir=settings.path.parent,
        route_resolver=lambda battle: route_of(None, [battle]),
        route_version=game_tables.generation,
        version=__version__,
        quest_battles=quest_battles(),
        updates=updates,
        save_backups=save_backups,
        launch_with_game=launch_with_game,
        storage=DataFolderMeter(settings.path.parent),
    )
    return AppRuntime(operations, events, settings, runs, battles, scanner,
                      game_import=GameAssetsImport(settings, events),
                      builds=BuildStore(settings.path.parent / "builds.json"), updates=updates, save_backups=save_backups,
                      launch_with_game=launch_with_game, take_notices=take_notices,
                      companion=Companion(settings, settings.path.parent / "companion.json"))
