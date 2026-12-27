"""Protocol and restriction tests for native-host/figpeek_host.py (stdlib only)."""
import base64, json, os, pathlib, struct, subprocess, sys, tempfile, unittest
from urllib.parse import quote

HOST = pathlib.Path(__file__).resolve().parent.parent / "native-host" / "figpeek_host.py"


def frame(obj):
    body = json.dumps(obj).encode()
    return struct.pack("=I", len(body)) + body


def run(*msgs, raw=b""):
    out = subprocess.run([sys.executable, str(HOST)], input=b"".join(map(frame, msgs)) + raw,
                         capture_output=True, timeout=30).stdout
    res, i = [], 0
    while i < len(out):
        (n,) = struct.unpack("=I", out[i:i + 4])
        assert n <= 1024 * 1024, "Firefox rejects messages over 1 MiB"
        res.append(json.loads(out[i + 4:i + 4 + n]))
        i += 4 + n
    return res


class HostTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = pathlib.Path(tmp.name).resolve()

    def file(self, name, data):
        p = self.dir / name
        p.write_bytes(data)
        return p.as_uri()

    def assertRefused(self, url, code):
        res = run({"op": "read", "url": url})
        self.assertEqual([(m["op"], m.get("code")) for m in res], [("error", code)])

    def test_ping(self):
        self.assertEqual(run({"op": "ping"}), [{"op": "pong", "version": 1}])

    def test_reads_large_file_in_chunks(self):
        data = b"%PDF-1.7\n" + os.urandom(1_700_000)
        res = run({"op": "read", "url": self.file("大檔 有空格.pdf", data)})
        self.assertEqual(res[0], {"op": "meta", "size": len(data), "name": "大檔 有空格.pdf"})
        self.assertEqual(res[-1], {"op": "end"})
        self.assertEqual(b"".join(base64.b64decode(m["data"]) for m in res[1:-1]), data)
        self.assertGreater(len(res), 3)

    def test_refuses_everything_else(self):
        self.assertRefused(self.file("fake.pdf", b"not a pdf"), "not-pdf")
        self.assertRefused(self.file("real.txt", b"%PDF-1.4"), "not-pdf")
        self.assertRefused((self.dir / "missing.pdf").as_uri(), "not-found")
        self.assertRefused("https://example.com/a.pdf", "bad-url")
        self.assertRefused(None, "bad-request")
        (self.dir / "dir.pdf").mkdir()
        self.assertRefused((self.dir / "dir.pdf").as_uri(), "not-pdf")

    @unittest.skipIf(os.name == "nt", "POSIX only")
    def test_posix_only_cases(self):
        self.assertRefused("file://evil/share/a.pdf", "bad-url")
        os.mkfifo(self.dir / "pipe.pdf")
        self.assertRefused((self.dir / "pipe.pdf").as_uri(), "not-pdf")  # must not block

    @unittest.skipUnless(os.name == "nt", "Windows only")
    def test_reads_network_share_paths(self):
        data = b"%PDF-1.7\n" + os.urandom(100)
        self.file("share 檔.pdf", data)
        drive, rest = os.path.splitdrive(str(self.dir / "share 檔.pdf"))
        # The administrative share of the local drive stands in for a server.
        tail = quote(drive[0] + "$" + rest.replace("\\", "/"), safe="/$")
        for url in (f"file://///localhost/{tail}",  # what Firefox produces
                    f"file://127.0.0.1/{tail}"):
            with self.subTest(url=url):
                res = run({"op": "read", "url": url})
                self.assertEqual([m["op"] for m in res], ["meta", "chunk", "end"], res)
                self.assertEqual(base64.b64decode(res[1]["data"]), data)

    @unittest.skipUnless(os.name == "nt", "Windows only")
    def test_extra_slashes_before_a_drive_are_not_a_share(self):
        url = self.file("a.pdf", b"%PDF-1.7\n")
        res = run({"op": "read", "url": url.replace("file:///", "file:////", 1)})
        self.assertEqual([m["op"] for m in res], ["meta", "chunk", "end"], res)

    def test_oversized_request_ends_the_session(self):
        res = run(raw=struct.pack("=I", 10**7) + frame({"op": "ping"}))
        self.assertEqual([m["op"] for m in res], ["error"])


if __name__ == "__main__":
    unittest.main()
