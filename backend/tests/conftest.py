import os
import sys
import tempfile
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

# Isolated state for the whole test session, set before the app reads its configuration.
_VAR = tempfile.mkdtemp(prefix="campaigniq-test-")
os.environ["CAMPAIGNIQ_VAR_DIR"] = _VAR
os.environ["CAMPAIGNIQ_MODE"] = "demo"
os.environ["CAMPAIGNIQ_ADMIN_TOKEN"] = ""
os.environ["CAMPAIGNIQ_POST_RATE_PER_MINUTE"] = "10000"


@pytest.fixture(scope="session")
def client():
    from fastapi.testclient import TestClient

    from campaigniq_api.main import app
    with TestClient(app) as c:
        yield c
