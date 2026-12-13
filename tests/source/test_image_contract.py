"""Check the shared runtime fixtures and the actual manifest version predicate."""
from pathlib import Path
import subprocess
import tomllib
import unittest

ROOT = Path(__file__).resolve().parents[2]


class ImageInputs(unittest.TestCase):
    def test_shared_language_fixture(self):
        source = "tests/browser/mono.toml"
        self.assertTrue((ROOT / source).is_file())
        self.assertIn(f"COPY {source} /opt/taffish-report-render/{source}",
                      (ROOT / "docker/Dockerfile").read_text().splitlines())

    def test_version_requires_exact_success(self):
        spec = tomllib.loads((ROOT / "taffish.toml").read_text())
        gate, = [cmd for cmd in spec["smoke"]["test"] if "report-render --version" in cmd]
        self.assertIn(gate, (ROOT / "docker/Dockerfile").read_text())
        expected = "taffish-report-render 0.5.0-r1"
        # Replace only the producer. Exercise the production shell comparison.
        self.assertEqual(gate.count("report-render --version"), 1)
        test = gate.replace("report-render --version", 'printf "%s" "$1"; exit "$2"')
        for output, status, valid in [(expected, 0, True), (expected[:-1] + "2", 0, False),
                                      ("", 0, False), (expected + "\nother", 0, False),
                                      (expected, 42, False)]:
            with self.subTest(output=output, status=status):
                result = subprocess.run(["sh", "-c", test, "probe", output, str(status)])
                self.assertEqual(result.returncode == 0, valid)
                if status:
                    self.assertEqual(result.returncode, status)
