#!/usr/bin/env python3
"""Execute the transactional entrypoint with inert Medusa and catalogue-guard stand-ins."""

import copy
import json
import os
from pathlib import Path
import shlex
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from verify import Reject
from verify_transactional import (
    MEDUSA_CATALOGUE_GUARD, MEDUSA_MIGRATE, MEDUSA_START, MEDUSA_TRANSACTION_START,
    REDIS_BASE, REDIS_QUEUE, SECRET, SERVICE, verify_transactional,
)

FLAG = "COMMERCE_PREVIEW_STRIPE_PROCESS_WEBHOOKS"


def run_startup(command, failure=""):
    if command != MEDUSA_TRANSACTION_START:
        raise AssertionError("transactional startup must match the exact verified command")
    with tempfile.TemporaryDirectory(prefix="commerce-startup-fixture-") as directory:
        root = Path(directory)
        stub = root / "observe"
        stub.write_text(r"""#!/bin/sh
set -eu
step=$1
# The pinned Medusa CLI loads config for db:migrate in server mode.
if [ "$step" = db:migrate ]; then MEDUSA_WORKER_MODE=server; fi
printf '%s %s %s\n' "$step" "$COMMERCE_PREVIEW_STRIPE_PROCESS_WEBHOOKS" "$MEDUSA_WORKER_MODE" >> "$RECORD"
if [ "$step" = "$FAIL_AT" ]; then exit 13; fi
""")
        stub.chmod(0o700)
        substitute = shlex.quote(str(stub))
        shell = command[2].replace(MEDUSA_MIGRATE, substitute + " db:migrate") \
            .replace(MEDUSA_CATALOGUE_GUARD, substitute + " guard") \
            .replace(MEDUSA_START, "exec " + substitute + " start")
        record = root / "events"
        result = subprocess.run([*command[:2], shell], capture_output=True, timeout=10, check=False,
                                env={"PATH": os.defpath, "HOME": directory, FLAG: "true",
                                     "MEDUSA_WORKER_MODE": "shared", "FAIL_AT": failure, "RECORD": str(record)})
        return result.returncode, record.read_text().splitlines()


def check_startup_lifecycle(command):
    assert run_startup(command) == (0, ["db:migrate false server", "guard true shared", "start true shared"])
    assert run_startup(command, "db:migrate") == (13, ["db:migrate false server"])
    assert run_startup(command, "guard") == (13, ["db:migrate false server", "guard true shared"])


class TransactionStartupTest(unittest.TestCase):
    def test_only_migration_disables_processing_and_failures_stop_boot(self):
        overlay = json.loads(Path(__file__).with_name("stripe-sandbox-worker.json").read_text())
        check_startup_lifecycle(overlay["services"]["medusa"]["command"])


    def test_baseline_image_command_can_be_absent_or_null_but_not_overridden(self):
        for has_command in (False, True):
            with self.subTest(has_command=has_command):
                egress = {"services": {
                    "medusa": {"environment": {"MEDUSA_WORKER_MODE": "server", "REDIS_URL": "redis://redis:6379/0"}},
                    "redis": {"command": REDIS_BASE},
                }}
                if has_command:
                    egress["services"]["medusa"]["command"] = None
                live = copy.deepcopy(egress)
                medusa = live["services"]["medusa"]
                medusa["command"] = MEDUSA_TRANSACTION_START
                medusa["environment"].update({FLAG: "true", "MEDUSA_WORKER_MODE": "shared"})
                live["services"]["redis"]["command"] = REDIS_QUEUE
                live["services"][SERVICE] = {"fixture": True}
                live["secrets"] = {SECRET: {"fixture": True}}
                baseline = copy.deepcopy(egress)
                candidate = copy.deepcopy(live)
                # Isolate the worker delta; the rendered Compose test covers upstream validators.
                with patch("verify_transactional.check_egress_delta"), patch("verify_transactional.check_webhook_delta"):
                    verify_transactional({}, egress, live, {}, Path("."))
                    self.assertEqual(egress, baseline)
                    self.assertEqual(live, candidate)
                    for override in ([], "", ["not-the-image-command"]):
                        changed = copy.deepcopy(egress)
                        changed["services"]["medusa"]["command"] = override
                        with self.assertRaises(Reject):
                            verify_transactional({}, changed, live, {}, Path("."))
                    wrong = copy.deepcopy(live)
                    wrong["services"]["medusa"]["command"] = None
                    with self.assertRaises(Reject):
                        verify_transactional({}, egress, wrong, {}, Path("."))


if __name__ == "__main__":
    unittest.main()
