from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from sqlalchemy import func, select

from app.api.routes import router
from app.core.config import get_settings
from app.db.database import AsyncSessionLocal, init_db
from app.db.models import SkuCatalog
from app.db.seed import seed_catalog_only, seed_database


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db()
    if get_settings().auto_seed_demo_data:
        await seed_database()
    else:
        async with AsyncSessionLocal() as db:
            count = (await db.execute(select(func.count(SkuCatalog.id)))).scalar_one()
            if count == 0:
                await seed_catalog_only()
    yield


app = FastAPI(
    title="Kiro OrderDesk AI Agent Backend",
    version="0.1.0",
    description="Infer-a-Thon Track 1: B2B WhatsApp Distributor Copilot powered by SIE & Gemini",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(router)
