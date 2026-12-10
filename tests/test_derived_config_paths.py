from __future__ import annotations

import importlib.util
import os
import unittest
from pathlib import Path
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("derived_config_paths", ROOT / "scripts/render-derived-configs.py")
RENDERER = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(RENDERER)


class DerivedConfigPathTests(unittest.TestCase):
    def test_same_drive_paths_still_resolve_to_the_original_source(self) -> None:
        source = ROOT / "upstreams/cloudflare_temp_email/worker"
        output = ROOT / ".tmp/config-paths"
        for value in ("src/index.ts", "../frontend/dist"):
            with self.subTest(value=value):
                result = RENDERER.rebase_relative_path(value, source, output)
                self.assertFalse(Path(result).is_absolute())
                self.assertEqual((output / result).resolve(), (source / value).resolve())

    def test_absolute_blank_and_non_string_values_are_unchanged(self) -> None:
        for value in (str(ROOT / "synthetic/index.ts"), "", "  ", None, 7):
            with self.subTest(value=value):
                self.assertEqual(RENDERER.rebase_relative_path(value, ROOT, ROOT), value)

    @unittest.skipUnless(os.name == "nt", "Windows drive semantics required")
    def test_cross_drive_entry_and_assets_use_absolute_paths_without_io(self) -> None:
        source = Path("D:/synthetic/worker")
        output = Path("C:/synthetic/output")
        for value in ("src/index.ts", "../frontend/dist"):
            with self.subTest(value=value):
                result = RENDERER.rebase_relative_path(value, source, output)
                self.assertEqual(result, (source / value).resolve().as_posix())

    def test_unrelated_relpath_errors_are_not_silenced(self) -> None:
        with patch.object(RENDERER.os.path, "relpath", side_effect=ValueError("invalid path")):
            with self.assertRaisesRegex(ValueError, "invalid path"):
                RENDERER.rebase_relative_path("src/index.ts", ROOT, ROOT)


if __name__ == "__main__":
    unittest.main()
