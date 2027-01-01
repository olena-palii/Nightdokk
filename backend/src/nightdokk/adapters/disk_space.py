import ctypes
import shutil
import sys
from contextlib import suppress
from pathlib import Path

from nightdokk.core.models import DiskFullError

_CORE_FOUNDATION = "/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation"
_AVAILABLE_KEY = "kCFURLVolumeAvailableCapacityForImportantUsageKey"
_SIGNED_64_BITS = 4
_FREE_AT_ONCE_BYTES = 1_000_000_000


def check_free_space(path: Path, required: int) -> int:
    free = shutil.disk_usage(path).free
    if free >= required:
        return free
    available = available_on_macos(path)
    if available is None:
        raise DiskFullError(
            f"Insufficient disk space at {path}: {free} bytes available, {required} required"
        )
    if available < required:
        raise DiskFullError(
            f"Insufficient disk space at {path}: {_gigabytes(available)} available, "
            f"{_gigabytes(required)} required"
        )
    at_once = min(_FREE_AT_ONCE_BYTES, required)
    if free < at_once:
        raise DiskFullError(
            f"Insufficient disk space at {path}: macOS reports {_gigabytes(available)} available, "
            f"but only {_gigabytes(free)} is free right now, {_gigabytes(at_once)} required"
        )
    return free


def available_on_macos(path: Path) -> int | None:
    if sys.platform != "darwin":
        return None
    with suppress(OSError, AttributeError, ValueError):
        return _ask_core_foundation(path)
    return None


def _gigabytes(size: int) -> str:
    return f"{size // 100_000_000 / 10:.1f} GB"


def _ask_core_foundation(path: Path) -> int | None:
    library = ctypes.CDLL(_CORE_FOUNDATION)
    create = library.CFURLCreateFromFileSystemRepresentation
    create.restype = ctypes.c_void_p
    create.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_long, ctypes.c_bool]
    read = library.CFURLCopyResourcePropertyForKey
    read.restype = ctypes.c_bool
    read.argtypes = [ctypes.c_void_p] * 4
    convert = library.CFNumberGetValue
    convert.restype = ctypes.c_bool
    convert.argtypes = [ctypes.c_void_p, ctypes.c_long, ctypes.c_void_p]
    release = library.CFRelease
    release.restype = None
    release.argtypes = [ctypes.c_void_p]
    key = ctypes.c_void_p.in_dll(library, _AVAILABLE_KEY)
    name = bytes(path)
    url = create(None, name, len(name), True)
    if not url:
        return None
    number = ctypes.c_void_p()
    value = ctypes.c_int64()
    try:
        if read(url, key, ctypes.byref(number), None) and number:
            convert(number, _SIGNED_64_BITS, ctypes.byref(value))
    finally:
        if number:
            release(number)
        release(url)
    return value.value or None
