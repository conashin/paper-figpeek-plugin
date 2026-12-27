#!/usr/bin/env python3
"""FigPeek local-file helper for Firefox (native messaging host "figpeek_host").

Firefox does not let extensions read file:// URLs. This helper reads a local
PDF on FigPeek's behalf and streams it back over the native messaging pipe.

It only ever reads regular files whose name ends in ".pdf" and whose first
1024 bytes contain the "%PDF-" header; anything else is refused. Firefox
starts it only for the extension IDs listed in the host manifest
("allowed_extensions"), and it exits when Firefox closes the pipe.

Protocol (one JSON message per frame, 4-byte native-endian length prefix):
  -> {"op": "ping"}                 <- {"op": "pong", "version": 1}
  -> {"op": "read", "url": "file:///…/x.pdf"}
                                    <- {"op": "meta", "size": N, "name": "x.pdf"}
                                    <- {"op": "chunk", "data": "<base64>"} …
                                    <- {"op": "end"}
  on any failure                    <- {"op": "error", "code": "…", "message": "…"}
"""

import base64
import json
import os
import re
import stat
import struct
import sys
from urllib.parse import unquote_to_bytes, urlsplit

VERSION = 1
# Firefox accepts at most 1 MiB per message from the host. 600 000 raw bytes
# become 800 000 base64 characters, well under that with the JSON wrapper.
CHUNK = 600_000
MAX_SIZE = 1 << 30  # 1 GiB
MAX_REQUEST = 64 * 1024


class HostError(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


class FatalError(HostError):
    """The pipe is out of sync: report and exit."""


def binary_stdio():
    if sys.platform == "win32":
        import msvcrt

        msvcrt.setmode(sys.stdin.fileno(), os.O_BINARY)
        msvcrt.setmode(sys.stdout.fileno(), os.O_BINARY)
    return sys.stdin.buffer, sys.stdout.buffer


def read_message(stdin):
    raw = stdin.read(4)
    if len(raw) < 4:
        return None  # Firefox closed the pipe
    (length,) = struct.unpack("=I", raw)
    if length > MAX_REQUEST:
        raise FatalError("bad-request", "request too large")
    body = stdin.read(length)
    if len(body) < length:
        return None
    return json.loads(body.decode("utf-8"))


def send(stdout, obj):
    body = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    stdout.write(struct.pack("=I", len(body)))
    stdout.write(body)
    stdout.flush()


def path_from_file_url(url):
    if not isinstance(url, str):
        raise HostError("bad-request", "missing url")
    parts = urlsplit(url)
    if parts.scheme.lower() != "file":
        raise HostError("bad-url", "not a file:// URL")
    host = parts.netloc.lower()
    if sys.platform == "win32":
        from urllib.request import url2pathname

        # url2pathname treats UNC paths differently from one Python release to
        # the next, so the two leading backslashes are added here.
        if host not in ("", "localhost"):
            return "\\\\" + url2pathname(parts.netloc + parts.path)  # UNC share
        rest = parts.path.lstrip("/")
        if parts.path.startswith("//") and not re.match(r"[A-Za-z][:|]", rest):
            # Firefox writes \\server\share as file://///server/share.
            return "\\\\" + url2pathname(rest)
        return url2pathname("/" + rest)  # "/C:/a%20b.pdf" -> "C:\\a b.pdf"
    if host not in ("", "localhost"):
        raise HostError("bad-url", "remote file:// hosts are not supported")
    # File names are bytes on POSIX; Firefox percent-encodes them as UTF-8.
    return os.fsdecode(unquote_to_bytes(parts.path))


def open_pdf(path):
    if not path.lower().endswith(".pdf"):
        raise HostError("not-pdf", "only .pdf files can be opened")
    try:
        # Check first: opening a FIFO or device named "x.pdf" could block.
        if not stat.S_ISREG(os.stat(path).st_mode):
            raise HostError("not-pdf", "not a regular file")
        f = open(path, "rb")
    except FileNotFoundError:
        raise HostError("not-found", "file not found")
    except PermissionError:
        raise HostError("denied", "permission denied")
    except OSError as e:
        raise HostError("io", e.strerror or str(e))
    try:
        st = os.fstat(f.fileno())
        if not stat.S_ISREG(st.st_mode):
            raise HostError("not-pdf", "not a regular file")
        if st.st_size > MAX_SIZE:
            raise HostError("too-large", "file is larger than 1 GiB")
        if b"%PDF-" not in f.read(1024):
            raise HostError("not-pdf", "file does not start with a PDF header")
        f.seek(0)
        return f, st.st_size
    except BaseException:
        f.close()
        raise


def handle_read(stdout, url):
    path = path_from_file_url(url)
    f, size = open_pdf(path)
    with f:
        send(stdout, {"op": "meta", "size": size, "name": os.path.basename(path)})
        sent = 0
        while sent < size:
            block = f.read(min(CHUNK, size - sent))
            if not block:
                break  # the file shrank while we were reading it
            send(stdout, {"op": "chunk", "data": base64.b64encode(block).decode("ascii")})
            sent += len(block)
    if sent != size:
        raise HostError("io", "file changed while reading")
    send(stdout, {"op": "end"})


def main():
    stdin, stdout = binary_stdio()
    while True:
        try:
            msg = read_message(stdin)
            if msg is None:
                return
            op = msg.get("op") if isinstance(msg, dict) else None
            if op == "ping":
                send(stdout, {"op": "pong", "version": VERSION})
            elif op == "read":
                handle_read(stdout, msg.get("url"))
            else:
                raise HostError("bad-request", "unknown op")
        except HostError as e:
            send(stdout, {"op": "error", "code": e.code, "message": str(e)})
            if isinstance(e, FatalError):
                return
        except (ValueError, UnicodeDecodeError):
            send(stdout, {"op": "error", "code": "bad-request", "message": "malformed message"})


if __name__ == "__main__":
    main()
