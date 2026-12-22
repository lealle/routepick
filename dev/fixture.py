"""Local AI fixtures. Exercise real service authentication without paid calls."""
import secrets
from pathlib import Path

from fastapi import FastAPI
from pydantic import BaseModel, Field

from internal_auth import InternalKeyMiddleware

key_file = Path("/internal/key")
if not key_file.exists():
    key_file.write_text(secrets.token_hex(32))

app = FastAPI()
app.add_middleware(InternalKeyMiddleware, api_key=key_file.read_text())


class Trip(BaseModel):
    destination: list[str]
    days: int = Field(ge=1, le=10)
    tags: list[str] = []


class Places(BaseModel):
    places: list
    days: int = Field(default=1, ge=1, le=10)


@app.post("/generate")
def generate(trip: Trip):
    return {"optimized_places": [
        [dict(id=f"demo-{i}", name=f"Demo {i}", day=i, lat=37.56+i/1000,
              lng=126.98, duration_min=60, visit_order=1)]
        for i in range(1, trip.days + 1)
    ]}


@app.post("/optimize")
def optimize(route: Places):
    return {"optimized_places": [route.places[i::route.days] for i in range(route.days)]}


@app.post("/nearby")
def nearby(route: Places):
    return {"recommendations": []}
