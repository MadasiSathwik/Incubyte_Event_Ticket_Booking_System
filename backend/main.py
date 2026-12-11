from fastapi import FastAPI, status
from pydantic import BaseModel

app = FastAPI()


class RegistrationRequest(BaseModel):
    email: str
    password: str


@app.post("/api/auth/register", status_code=status.HTTP_201_CREATED)
def register(registration: RegistrationRequest) -> dict[str, str]:
    return {"email": registration.email}
