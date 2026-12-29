import pytest

from app.gamemem import citra
from app.system.memory import Region

SIZE = 0x1000


class Regions:
    def __init__(self, *regions, unreadable=()):
        self._regions, self.unreadable = regions, set(unreadable)

    def regions(self):
        return iter(self._regions)

    def read(self, address, size):
        if any(address <= bad < address + size for bad in self.unreadable):
            return None
        return bytes((address + i) % 251 for i in range(size))


@pytest.fixture(autouse=True)
def small_memory(monkeypatch):
    monkeypatch.setattr(citra, "FCRAM_SIZE", SIZE)
    monkeypatch.setattr(citra, "SLACK", 0x100)


def region(base, size, writable=True):
    return Region(base, size, False, writable)


def test_regions_of_the_right_size_come_first_the_closest_first():
    process = Regions(region(0x10000, 0x3000), region(0x20000, SIZE + 0x80), region(0x30000, SIZE))
    assert citra.fcram_regions(process) == [(0x30000, 0x31000), (0x20000, 0x21080), (0x10000, 0x13000)]


def test_back_to_back_regions_count_as_one_and_small_or_read_only_ones_not_at_all():
    process = Regions(region(0x10000, 0x800), region(0x10800, 0x800), region(0x20000, 0x800),
                      region(0x30000, SIZE, writable=False))
    assert citra.fcram_regions(process) == [(0x10000, 0x11000)]


def test_a_fitting_region_counts_on_its_own_beside_others():
    process = Regions(region(0x10000, 0x800), region(0x10800, SIZE))
    assert citra.fcram_regions(process) == [(0x10800, 0x11800), (0x10000, 0x11800)]


def test_reads_use_the_games_addresses_and_stay_inside_the_block():
    fcram = citra.Fcram(Regions(), 0x5000)
    assert fcram.read(citra.OLD_LINEAR + 4, 2) == bytes((0x5004 % 251, 0x5005 % 251))
    assert fcram.read(citra.OLD_LINEAR - 1, 2) is None
    assert fcram.read(citra.OLD_LINEAR + SIZE - 1, 2) is None


def test_chunks_overlap_and_leave_out_unreadable_pieces():
    pieces = list(citra.Fcram(Regions(unreadable={0x5000 + 0x500}), 0x5000).chunks(0x400, 0x10))
    assert [(a - citra.OLD_LINEAR, len(d)) for a, d in pieces] == [(0, 0x410), (0x800, 0x410), (0xC00, 0x400)]
