"""Regression tests for source and destination evidence in reconstruction maps."""
from __future__ import annotations

import runpy
import unittest
from pathlib import Path

VALIDATOR = Path(__file__).resolve().parents[1] / "scripts" / "validate_recon_map.py"
validate = runpy.run_path(str(VALIDATOR))["validate"]


def reconstruction_map() -> dict:
    return {
        "schema_version": "cometweb.reconstruction-map/v1",
        "source": {
            "name": "Reference app",
            "kind": "web_app",
            "ref": "https://example.invalid",
            "version": "observed-2026-10-04",
            "observed_at": "2026-10-04T00:00:00+02:00",
        },
        "destination": {
            "name": "CometWeb target",
            "kind": "repo_product",
            "ref": "working-tree",
            "version": "current",
            "observed_at": "2026-10-04T00:00:00+02:00",
        },
        "boundaries": {
            "allowed": ["public behavior", "mechanism-level adaptation"],
            "prohibited": ["private endpoints", "credentials", "proprietary data"],
            "default_transfer_mode": "REIMPLEMENT",
        },
        "evidence": [
            {
                "id": "E1",
                "subject": "source",
                "source": "reference app",
                "locator": "settings flow",
                "note": "The source exposes a recoverable state.",
                "claim_state": "OBSERVED",
                "confidence": 0.9,
            },
            {
                "id": "E2",
                "subject": "destination",
                "source": "target support notes",
                "locator": "recovery issue",
                "note": "The target has the corresponding problem.",
                "claim_state": "OBSERVED",
                "confidence": 0.8,
            },
        ],
        "screens": [{
            "id": "S1",
            "name": "Settings",
            "states": ["loading", "ready", "error"],
            "evidence_ids": ["E1"],
        }],
        "flows": [{
            "id": "F1",
            "name": "Recover an action",
            "steps": ["trigger", "recover", "confirm"],
            "evidence_ids": ["E1", "E2"],
        }],
        "features": [{
            "id": "FEAT1",
            "name": "Recoverable action",
            "priority": "must",
            "status": "done",
            "source_evidence_ids": ["E1"],
            "target_evidence_ids": ["E2"],
        }],
        "unknowns": ["Whether the recovery window needs a feature flag."],
    }


class ReconstructionMapTests(unittest.TestCase):
    def test_valid_evidence(self):
        self.assertEqual(validate(reconstruction_map()), [])

    def test_source_evidence_cannot_establish_destination_behavior(self):
        payload = reconstruction_map()
        payload["features"][0]["target_evidence_ids"] = ["E1"]
        self.assertIn("features[0].target_evidence_ids must reference destination evidence: E1", validate(payload))

    def test_flow_requires_known_evidence(self):
        payload = reconstruction_map()
        payload["flows"][0]["evidence_ids"] = ["E404"]
        self.assertIn("flows[0].evidence_ids references unknown evidence: E404", validate(payload))

    def test_map_retains_reconstruction_boundaries(self):
        payload = reconstruction_map()
        payload["boundaries"]["prohibited"] = ["assets"]
        self.assertTrue(validate(payload))
