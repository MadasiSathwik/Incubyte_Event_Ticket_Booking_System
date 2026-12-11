from fastapi import status
from fastapi.testclient import TestClient

from backend.main import app


def test_list_events_requires_authentication():
    with TestClient(app) as client:
        response = client.get("/api/events")

    assert response.status_code == status.HTTP_401_UNAUTHORIZED
