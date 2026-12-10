from __future__ import annotations

import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

import yaml


ROOT = Path(__file__).resolve().parents[1]
WORKFLOW = ROOT / ".github/workflows/reusable-validate.yml"


@unittest.skipUnless(os.name == "nt", "Windows CI command shims required")
class ValidateCorepackSetupTests(unittest.TestCase):
    def test_isolated_setup_stops_on_each_native_failure(self) -> None:
        shell = shutil.which("pwsh") or shutil.which("powershell")
        if not shell:
            self.skipTest("PowerShell required")
        workflow = yaml.safe_load(WORKFLOW.read_text(encoding="utf-8"))
        step = next(step for step in workflow["jobs"]["validate"]["steps"]
                    if step["name"] == "Install and Enable Corepack")
        self.assertNotIn("--force", step["run"])
        self.assertNotIn("Remove-Item", step["run"])
        for install_exit, enable_exit in ((7, 0), (0, 9), (0, 0)):
            with self.subTest(install_exit=install_exit, enable_exit=enable_exit):
                with tempfile.TemporaryDirectory(prefix="ee-corepack-") as temporary:
                    temp = Path(temporary)
                    prefix = temp / "easyemail-corepack"
                    prefix.mkdir()
                    (prefix / "corepack.cmd").write_text(
                        f"@echo off\necho enable-ran %*\nexit /b {enable_exit}\n", encoding="utf-8")
                    probe = temp / "setup.ps1"
                    probe.write_text(
                        "$ErrorActionPreference = 'Stop'\n"
                        "$PSNativeCommandUseErrorActionPreference = $false\n"
                        "function npm {\n"
                        "  if (($args -join ' ') -ne \"install --global corepack@0.34.6 --prefix $env:RUNNER_TEMP\\easyemail-corepack\") { throw 'unexpected npm args' }\n"
                        f"  $global:LASTEXITCODE = {install_exit}\n"
                        "}\n" + step["run"] + "\nWrite-Output 'setup-complete'\n",
                        encoding="utf-8")
                    path_file = temp / "github-path"
                    env = {**os.environ, "RUNNER_TEMP": str(temp), "GITHUB_PATH": str(path_file)}
                    result = subprocess.run(
                        [shell, "-NoProfile", "-NonInteractive", "-File", str(probe)],
                        env=env, capture_output=True, text=True, timeout=30)
                    self.assertEqual(result.returncode, install_exit or enable_exit, result.stderr)
                    if install_exit:
                        self.assertNotIn("enable-ran", result.stdout)
                    else:
                        self.assertIn(f"enable-ran enable pnpm --install-directory {prefix}", result.stdout)
                    if install_exit or enable_exit:
                        self.assertNotIn("setup-complete", result.stdout)
                        self.assertFalse(path_file.exists())
                    else:
                        self.assertIn("setup-complete", result.stdout)
                        self.assertEqual(path_file.read_text(encoding="utf-8-sig").strip(), str(prefix))


if __name__ == "__main__":
    unittest.main()
