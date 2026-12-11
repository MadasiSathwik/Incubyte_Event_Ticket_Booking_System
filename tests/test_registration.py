from fastapi import status
from fastapi.testclient import TestClient

from backend.main import app


def test_successful_registration():
    with TestClient(app) as client:
        response = client.post(
            "/api/auth/register",
            json={"email": "fan@example.com", "password": "FictionalFanPass!42"},
        )

    assert response.status_code == status.HTTP_201_CREATED
