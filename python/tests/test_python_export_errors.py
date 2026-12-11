"""Python export of a design that still has errors, and the minimum mesh cell setting.

A design with errors used to make GET /api/designs/{id}/python a 422, so the Python panel had no
script and its Edit button stayed off: the design could not be fixed in code. The export now falls
back to a script written without the up-front checks and says why (``warning``)."""

import copy
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fairbeam.design import DesignError, blank_design, to_python  # noqa: E402
from fairbeam.design_checks import errors, lint  # noqa: E402


class LenientExport(unittest.TestCase):
    def test_strict_refuses_and_lenient_writes(self):
        d = blank_design("t", "T")
        d["model"]["name"] = ""   # a structural error check_design refuses
        with self.assertRaises(DesignError):
            to_python(d)
        source = to_python(d, strict=False)
        self.assertIn("def build(p: dict) -> Simulation:", source)
        compile(source, "design.py", "exec")

    def test_valid_design_is_unchanged(self):
        d = blank_design("t", "T")
        self.assertEqual(to_python(d), to_python(d, strict=False))

    def test_server_export_returns_a_warning(self):
        from fairbeam import modelfiles
        from fairbeam.server import App

        d = blank_design("broken", "Broken")
        d["model"]["name"] = ""
        app = App.__new__(App)
        with tempfile.TemporaryDirectory() as tmp:
            app.models_dir = Path(tmp)
            original = modelfiles.read_design_file
            modelfiles.read_design_file = lambda _dir, _id: {"design": copy.deepcopy(d)}
            try:
                res = App.design_python(app, "broken")
            finally:
                modelfiles.read_design_file = original
        self.assertIn("def build", res["source"])
        self.assertIn("name", res["warning"])


class MinimumCell(unittest.TestCase):
    def test_classic_mode_writes_min_cell(self):
        d = blank_design("t", "T")
        d["mesh"] = {"mode": "auto", "cells_per_wavelength": 20, "min_cell": 0.05}
        self.assertIn("min_cell=0.05", to_python(d))

    def test_adaptive_override_writes_min_cell(self):
        d = blank_design("t", "T")
        d["mesh"] = {"mode": "design", "overrides": {"min_cell": "0.02"}}
        source = to_python(d)
        self.assertIn("min_cell=0.02", source)
        d["mesh"]["overrides"] = {}
        self.assertNotIn("min_cell=", to_python(d))

    def test_non_positive_min_cell_is_an_error(self):
        for mesh, path in (({"mode": "auto", "min_cell": 0}, "mesh.min_cell"),
                           ({"mode": "design", "overrides": {"min_cell": -1}}, "mesh.overrides.min_cell")):
            d = blank_design("t", "T")
            d["mesh"] = mesh
            self.assertIn(path, [c["path"] for c in errors(lint(d))], mesh)


if __name__ == "__main__":
    unittest.main()
