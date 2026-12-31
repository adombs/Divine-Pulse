"""Phone companion: which reads a phone gets, pairing by code, and the rules for requests on the network address."""

import asyncio
import json
import re

import pytest
from fastapi import Request
from fastapi.testclient import TestClient

from app.infrastructure.companion import CODE_SECONDS, CODE_TRIES, Companion, is_private_lan, lan_address
from app.infrastructure.paths import FRONTEND_DIST
from app.infrastructure.settings import SettingsStore
from app.interface import security
from app.interface.api import events
from app.interface.companion_api import COMPANION_READS, DOWNLOADS, PC_READS, companion_may_read, phone_event
from app.main import create_app

LAN = "192.168.1.50"
LOCAL_URL = "http://127.0.0.1:8765"
LAN_URL = f"http://{LAN}:8765"


# Which reads a phone gets -----------------------------------------------------------------------------------------

def test_every_read_is_in_exactly_one_group(tmp_path):
    """A new GET route must be put in a group: a phone may read it, it describes the PC, or it is a download."""
    app = create_app(tmp_path, background=False)
    reads = {path for path, operations in app.openapi()["paths"].items() if "get" in operations}
    groups = [COMPANION_READS, PC_READS, DOWNLOADS]
    assert sorted(reads - set().union(*groups)) == [], "put each new GET route in a group in companion_api.py"
    assert sorted(set().union(*groups) - reads) == [], "a group names a route that is no longer served"
    for i, a in enumerate(groups):
        for b in groups[i + 1:]:
            assert a.isdisjoint(b)


@pytest.mark.parametrize(("path", "allowed"), [
    ("/api/runs", True), ("/api/runs/abc/units", True), ("/api/battle", True), ("/api/events", True),
    ("/api/settings", True), ("/api/about", False), ("/api/runs/abc/export", False), ("/api/runs/a/b/units", False),
    ("/api/runs/abc/units/x", False), ("/api/companion", False),
])
def test_phone_reads(path, allowed):
    assert companion_may_read(path) is allowed


# Pairing ----------------------------------------------------------------------------------------------------------

class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


@pytest.fixture
def companion(tmp_path):
    clock = Clock()
    settings = SettingsStore(tmp_path / "settings.json")
    settings.update(companion=True)
    c = Companion(settings, tmp_path / "companion.json", clock=clock)
    c.clock_ref = clock  # type: ignore[attr-defined]
    return c


def test_the_right_code_pairs_once_and_only_a_hash_is_kept(companion):
    code = companion.new_code()["code"]
    assert len(code) == 6 and code.isdigit()
    token = companion.pair(code, "Pixel")
    assert token and companion.token_ok(token)
    assert token not in companion.path.read_text("utf-8")
    assert companion.pair(code, "Again") is None  # one use
    assert [d["name"] for d in companion.devices()] == ["Pixel"]
    assert "hash" not in companion.devices()[0]


def test_wrong_codes_void_the_code(companion):
    code = companion.new_code()["code"]
    wrong = "000000" if code != "000000" else "111111"
    for _ in range(CODE_TRIES):
        assert companion.pair(wrong, "x") is None
    assert companion.pair(code, "x") is None


def test_a_code_runs_out(companion):
    code = companion.new_code()["code"]
    companion.clock_ref.now += CODE_SECONDS + 1
    assert companion.pair(code, "x") is None
    assert companion.status()["code_active"] is False


def test_turning_the_companion_off_voids_the_code(companion):
    code = companion.new_code()["code"]
    companion.settings.update(companion=False)
    assert companion.pair(code, "x") is None
    companion.settings.update(companion=True)
    assert companion.pair(code, "x") is None and companion.devices() == []


def test_revoking_a_device_stops_its_token(companion):
    token = companion.pair(companion.new_code()["code"], "Tablet")
    device = companion.devices()[0]["id"]
    assert companion.revoke(device)
    assert not companion.token_ok(token)
    assert not companion.revoke(device)


@pytest.mark.parametrize("token", [None, "", "x" * 500, "not-a-token"])
def test_bad_tokens(companion, token):
    companion.pair(companion.new_code()["code"], "x")
    assert not companion.token_ok(token)


def test_damaged_file_means_no_devices(companion):
    companion.path.write_text("{not json", "utf-8")
    assert companion.devices() == [] and not companion.token_ok("anything")


@pytest.mark.parametrize(("address", "ok"), [
    ("192.168.1.5", True), ("10.0.0.2", True), ("172.20.1.1", True), ("127.0.0.1", False), ("169.254.1.1", False),
    ("8.8.8.8", False), ("198.18.0.1", False), ("100.64.0.1", False), ("172.32.0.1", False), ("0.0.0.0", False), ("::1", False), ("fe80::1", False), ("nonsense", False),
])
def test_only_private_network_addresses(address, ok):
    assert is_private_lan(address) is ok


def test_lan_address_is_private_or_none():
    address = lan_address()
    assert address is None or is_private_lan(address)


# Requests on the network address ----------------------------------------------------------------------------------

@pytest.fixture
def app(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "ALLOWED_HOSTS", {"127.0.0.1", "localhost", "[::1]"})
    app = create_app(tmp_path, background=False)
    with TestClient(app, base_url=LOCAL_URL) as local:
        assert local.put("/api/settings", json={"companion": True}).status_code == 200
        app.state.runtime.companion.address = LAN
        app.state.runtime.companion.port = 8765
        yield app


@pytest.fixture
def local(app):
    with TestClient(app, base_url=LOCAL_URL) as c:
        yield c


@pytest.fixture
def phone(app):
    with TestClient(app, base_url=LAN_URL) as c:
        yield c


def paired(local, phone) -> dict:
    code = local.post("/api/companion/code").json()["code"]
    response = phone.post("/api/companion/pair", json={"code": code, "name": "Phone"})
    assert response.status_code == 200
    return {"x-divine-pulse-token": response.json()["token"]}


def test_a_paired_phone_reads_the_run(local, phone):
    assert phone.get("/api/runs").status_code == 401
    token = paired(local, phone)
    assert phone.get("/api/runs", headers=token).status_code == 200
    assert phone.get("/api/battle", headers=token).status_code == 200


@pytest.mark.parametrize(("method", "path"), [
    ("GET", "/api/about"), ("GET", "/api/runs/x/export"), ("PUT", "/api/settings"),
    ("POST", "/api/runs"), ("DELETE", "/api/runs/x"), ("POST", "/api/companion/code"), ("GET", "/api/companion"),
    ("POST", "/api/quit"),
])
def test_a_paired_phone_changes_nothing_and_never_sees_the_pc(local, phone, method, path):
    token = paired(local, phone)
    response = phone.request(method, path, headers=token, json={})
    assert response.status_code == 403
    assert "data_dir" not in response.text


def test_a_phone_gets_settings_and_game_files_without_the_pc(local, phone):
    local.put("/api/settings", json={"save_folder": "C:/Users/someone/saves"})
    token = paired(local, phone)
    settings = phone.get("/api/settings", headers=token).json()
    assert settings["companion"] is True
    assert not {"save_folder", "window", "port", "installation_version"} & settings.keys()
    assert "someone" not in phone.get("/api/settings", headers=token).text
    assert "folder" not in phone.get("/api/game-assets/status", headers=token).json()
    assert local.get("/api/settings").json()["save_folder"] == "C:/Users/someone/saves"


def test_a_phone_cant_pose_as_this_computer(phone):
    """Host is the client's to choose: on the network socket, a loopback name gets no loopback rules."""
    for host in ("localhost", "127.0.0.1:8765", "evil.example"):
        assert phone.get("/api/about", headers={"host": host}).status_code == 403


def test_other_sites_open_on_the_phone_are_refused(local, phone):
    token = paired(local, phone)
    response = phone.get("/api/runs", headers={**token, "origin": "http://evil.example", "sec-fetch-site": "cross-site"})
    assert response.status_code == 403


def test_the_page_loads_before_pairing(phone):
    assert phone.get("/").status_code != 403
    for path in ("/docs", "/redoc", "/openapi.json"):
        assert phone.get(path).status_code == 403


def test_add_to_home_screen_works_before_pairing(phone):
    """The browser reads the manifest and icons itself, so they come without a token and the page's rules allow them."""
    page = (FRONTEND_DIST.parent / "index.html").read_text("utf-8")
    link = re.search(r'<link rel="manifest" href="([^"]+)"', page)
    icon = re.search(r'<link rel="apple-touch-icon" href="([^"]+)"', page)
    assert link and icon
    response = phone.get(link.group(1))
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/manifest+json")
    policy = response.headers["content-security-policy"]
    assert "default-src 'self'" in policy and "manifest-src" not in policy
    manifest = response.json()
    assert (manifest["start_url"], manifest["scope"], manifest["display"]) == ("/", "/", "standalone")
    assert {i["sizes"] for i in manifest["icons"]} == {"192x192", "512x512"}
    assert {i["purpose"] for i in manifest["icons"]} == {"any", "maskable"}
    for src in [icon.group(1), *(i["src"] for i in manifest["icons"])]:
        picture = phone.get(src)
        assert picture.status_code == 200 and picture.headers["content-type"] == "image/png"


def test_turning_the_setting_off_stops_paired_phones(local, phone):
    token = paired(local, phone)
    assert local.put("/api/settings", json={"companion": False}).status_code == 200
    assert phone.get("/api/runs", headers=token).status_code == 401


@pytest.mark.parametrize("stop", ["unpair", "turn off"])
def test_an_open_stream_ends_once_the_phone_is_refused(app, local, phone, stop):
    """The token is checked when the stream opens, and the stream stays open for hours."""
    token = paired(local, phone)["x-divine-pulse-token"]

    async def silent():
        await asyncio.sleep(60)

    async def read(companion: bool) -> list[str]:
        scope = {"type": "http", "method": "GET", "path": "/api/events", "app": app, "query_string": b"",
                 "headers": [(b"x-divine-pulse-token", token.encode())] if companion else [], "companion": companion}
        stream = (await events(Request(scope, silent))).body_iterator
        got = [await anext(stream)]
        bus = app.state.runtime.events
        bus._deliver("event: battle\ndata: 1\n\n")
        got.append(await anext(stream))
        if companion:
            if stop == "unpair":
                local.delete(f"/api/companion/devices/{local.get('/api/companion').json()['devices'][0]['id']}")
            else:
                local.put("/api/settings", json={"companion": False})
        bus._deliver("event: battle\ndata: 2\n\n")
        bus._deliver(None)
        return got + [message async for message in stream]

    before, after = "event: battle\ndata: 1\n\n", "event: battle\ndata: 2\n\n"
    assert [m for m in asyncio.run(read(True)) if "hello" not in m] == [before]
    assert [m for m in asyncio.run(read(False)) if "hello" not in m] == [before, after]  # the PC's own window


def test_a_phone_gets_events_without_the_pc():
    """The game files' event carries their whole status, folder included; the status route trims it for a phone too."""
    status = {"available": True, "folder": "C:/Users/someone/game", "version": "1.2.0",
              "job": {"state": "done", "phase": "done", "done": 3, "total": 3, "error": "C:/Users/someone/x"}}
    sent = phone_event(f"event: game_assets\ndata: {json.dumps(status)}\n\n")
    assert "someone" not in sent
    data = json.loads(sent.split("data: ")[1])
    assert data["available"] and data["job"]["state"] == "done"  # what the page goes by to load the files again
    units = 'event: units_changed\ndata: {"run_id": "x"}\n\n'
    assert phone_event(units) == units
    # The update check and anything new stay on the PC.
    assert phone_event("event: update\ndata: {}\n\n") is None
    assert phone_event("event: something_new\ndata: {}\n\n") is None


def test_the_stream_keeps_the_pcs_events_from_a_phone(app, local, phone):
    token = paired(local, phone)["x-divine-pulse-token"]

    async def silent():
        await asyncio.sleep(60)

    async def read(companion: bool) -> list[str]:
        scope = {"type": "http", "method": "GET", "path": "/api/events", "app": app, "query_string": b"",
                 "headers": [(b"x-divine-pulse-token", token.encode())] if companion else [], "companion": companion}
        stream = (await events(Request(scope, silent))).body_iterator
        await anext(stream)
        for message in ("event: update\ndata: {}\n\n", "event: runs_changed\ndata: null\n\n", None):
            app.state.runtime.events._deliver(message)
        return [message.split("\n")[0] async for message in stream]

    assert asyncio.run(read(True)) == ["event: runs_changed"]
    assert asyncio.run(read(False)) == ["event: update", "event: runs_changed"]


def test_pairing_answers(local, phone):
    assert phone.post("/api/companion/pair", json={"code": "123456"}).status_code == 403
    status = local.get("/api/companion").json()
    assert status["enabled"] and status["listening"] and status["address"] == LAN_URL
    paired(local, phone)
    devices = local.get("/api/companion").json()["devices"]
    assert len(devices) == 1
    assert local.delete(f"/api/companion/devices/{devices[0]['id']}").status_code == 200
    assert json.loads((local.app.state.runtime.companion.path).read_text("utf-8"))["devices"] == []


def test_no_code_while_not_listening(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "ALLOWED_HOSTS", {"127.0.0.1", "localhost", "[::1]"})
    with TestClient(create_app(tmp_path, background=False), base_url=LOCAL_URL) as local:
        assert local.post("/api/companion/code").status_code == 409
        local.put("/api/settings", json={"companion": True})
        assert local.post("/api/companion/code").status_code == 409


def test_this_computer_is_unchanged(local):
    assert local.get("/api/settings").status_code == 200
    assert local.get("/api/about").status_code == 200


# Listening on the network address --------------------------------------------------------------------------------

class FakeSocket:
    def __init__(self, host: str, port: int) -> None:
        self.host, self.port, self.closed = host, port, False

    def close(self) -> None:
        self.closed = True


def test_the_launcher_listens_on_both_addresses(companion, monkeypatch):
    from app import __main__ as launcher

    monkeypatch.setattr(launcher, "_listen", FakeSocket)
    monkeypatch.setattr(launcher, "lan_address", lambda: LAN)
    companion.settings.update(companion=False)
    assert launcher._companion_sockets(companion, 8765) is None
    companion.settings.update(companion=True)
    sockets = launcher._companion_sockets(companion, 8765)
    assert [(s.host, s.port) for s in sockets] == [("127.0.0.1", 8765), (LAN, 8765)]
    assert (companion.address, companion.port, companion.error) == (LAN, 8765, None)


def test_the_launcher_says_why_it_cant_listen(companion, monkeypatch):
    from app import __main__ as launcher

    companion.settings.update(companion=True)
    monkeypatch.setattr(launcher, "lan_address", lambda: None)
    assert launcher._companion_sockets(companion, 8765) is None
    assert "local network" in companion.error and companion.address is None

    def taken(host, port):
        raise OSError(10048, "Only one usage of each socket address")

    monkeypatch.setattr(launcher, "lan_address", lambda: LAN)
    monkeypatch.setattr(launcher, "_listen", taken)
    assert launcher._companion_sockets(companion, 8765) is None
    assert LAN in companion.error and companion.address is None
