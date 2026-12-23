"""Phone companion: other devices on the local network pair with a short code and then read the run with a token.

Off unless Settings → General → Phone companion is on. Pairing: the PC makes a six-digit code that lasts two minutes;
a phone that sends it back gets a token, which it keeps and sends with every request. Five wrong codes void the code,
so it can't be guessed. Only a hash of each token is kept (companion.json in the data folder), so the file alone
doesn't let anyone in. Revoking a device drops its hash.
"""

from __future__ import annotations

import hashlib
import hmac
import ipaddress
import json
import secrets
import socket
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

from .json_files import atomic_write_text
from .settings import SettingsStore

CODE_SECONDS = 120
CODE_TRIES = 5
MAX_DEVICES = 10
#: The private ranges home and office networks use (RFC 1918). `ip.is_private` takes in more than these, such as
#: 198.18.0.0/15, which some VPNs give the PC.
LAN_NETWORKS = tuple(ipaddress.IPv4Network(n) for n in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"))


def lan_address() -> str | None:
    """This PC's address on its local network (192.168.x.y, 10.x.y.z, 172.16-31.x.y), or None when it has none.

    The address the PC would send from to reach a private address: connecting a UDP socket sends nothing. A public or
    link-local address is never used, so the companion can't end up reachable from the internet.
    """
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("10.255.255.255", 1))
            address = s.getsockname()[0]
    except OSError:
        return None
    return address if is_private_lan(address) else None


def is_private_lan(address: str) -> bool:
    try:
        ip = ipaddress.IPv4Address(address)
    except ValueError:
        return False
    return any(ip in network for network in LAN_NETWORKS)


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


@dataclass
class _Code:
    code: str
    expires: float
    tries: int = 0


@dataclass
class Companion:
    """The pairing code, the paired devices, and whether the network side is listening."""

    settings: SettingsStore
    path: Path
    #: The address the server listens on besides loopback, once it does (set by the launcher).
    address: str | None = None
    port: int | None = None
    #: Why the network side isn't listening although the setting is on (shown on the Settings row).
    error: str | None = None
    clock: Callable[[], float] = field(default=time.monotonic, repr=False)
    _code: _Code | None = field(default=None, init=False, repr=False)
    _lock: threading.Lock = field(default_factory=threading.Lock, init=False, repr=False)

    # The paired devices -------------------------------------------------------------------------------------------

    def _devices(self) -> list[dict]:
        try:
            data = json.loads(self.path.read_text("utf-8"))
            devices = data.get("devices", []) if isinstance(data, dict) else []
            return [d for d in devices if isinstance(d, dict) and isinstance(d.get("hash"), str)]
        except (OSError, ValueError):
            return []

    def _save(self, devices: list[dict]) -> None:
        atomic_write_text(self.path, json.dumps({"devices": devices}, indent=2))

    def devices(self) -> list[dict]:
        """The paired devices for Settings: id, name and when it paired (never the hash)."""
        return [{"id": d["id"], "name": d.get("name", "Phone"), "paired": d.get("paired", "")} for d in self._devices()]

    def revoke(self, device_id: str) -> bool:
        with self._lock:
            devices = self._devices()
            kept = [d for d in devices if d.get("id") != device_id]
            if len(kept) == len(devices):
                return False
            self._save(kept)
            return True

    def token_ok(self, token: str | None) -> bool:
        if not token or len(token) > 200:
            return False
        digest = _hash(token)
        # Every hash is compared, so the time taken says nothing about which one was close.
        found = False
        for device in self._devices():
            found |= hmac.compare_digest(device["hash"], digest)
        return found

    # Pairing ----------------------------------------------------------------------------------------------------

    @property
    def enabled(self) -> bool:
        return bool(self.settings.get().companion)

    def new_code(self) -> dict:
        """A fresh code, replacing any earlier one."""
        with self._lock:
            self._code = _Code(f"{secrets.randbelow(1_000_000):06d}", self.clock() + CODE_SECONDS)
            return {"code": self._code.code, "seconds": CODE_SECONDS}

    def pair(self, code: str, name: str) -> str | None:
        """A new device's token for the right code, or None. A wrong code counts as a try; the fifth voids it, and none
        works while the companion is off."""
        with self._lock:
            current = self._code
            if current is None or self.clock() > current.expires or not self.enabled:
                self._code = None
                return None
            if not hmac.compare_digest(current.code.encode(), code.strip().encode()):
                current.tries += 1
                if current.tries >= CODE_TRIES:
                    self._code = None
                return None
            self._code = None
            token = secrets.token_urlsafe(32)
            devices = self._devices()[-(MAX_DEVICES - 1):]
            devices.append({"id": secrets.token_hex(6), "name": name.strip()[:40] or "Phone",
                            "paired": time.strftime("%Y-%m-%d %H:%M"), "hash": _hash(token)})
            self._save(devices)
            return token

    def status(self) -> dict:
        code = self._code
        live = code is not None and self.clock() <= code.expires
        return {
            "enabled": self.enabled,
            "listening": self.address is not None,
            "address": f"http://{self.address}:{self.port}" if self.address else None,
            "error": self.error,
            "code_active": live,
            "devices": self.devices(),
        }
