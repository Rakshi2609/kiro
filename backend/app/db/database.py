from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase
from sqlalchemy import event, text

from app.core.config import get_settings


class Base(DeclarativeBase):
    pass


settings = get_settings()
is_postgres = settings.database_url.startswith("postgresql")

engine = create_async_engine(
    settings.database_url,
    echo=False,
    future=True,
    connect_args={"timeout": 30} if not is_postgres else {},
)

if not is_postgres:
    @event.listens_for(engine.sync_engine, "connect")
    def _set_sqlite_pragmas(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA synchronous=NORMAL")
        cursor.execute("PRAGMA busy_timeout=30000")
        cursor.close()

AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
)


async def init_db() -> None:
    if is_postgres:
        async with engine.begin() as conn:
            await conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
    from app.db import models  # noqa: F401
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        if is_postgres:
            await conn.execute(
                text("ALTER TABLE sku_catalog ADD COLUMN IF NOT EXISTS cost_price DOUBLE PRECISION DEFAULT 0.0")
            )
            for tbl in ("customers", "sku_catalog", "conversation_threads", "orders", "purchase_bills"):
                await conn.execute(
                    text(f"ALTER TABLE {tbl} ADD COLUMN IF NOT EXISTS owner_user_id VARCHAR(64)")
                )
        else:
            res = await conn.execute(text("PRAGMA table_info(sku_catalog)"))
            cols = {row[1] for row in res.fetchall()}
            if "cost_price" not in cols:
                await conn.execute(text("ALTER TABLE sku_catalog ADD COLUMN cost_price FLOAT DEFAULT 0.0"))
            for tbl in ("customers", "sku_catalog", "conversation_threads", "orders", "purchase_bills"):
                tres = await conn.execute(text(f"PRAGMA table_info({tbl})"))
                tcols = {row[1] for row in tres.fetchall()}
                if "owner_user_id" not in tcols:
                    await conn.execute(text(f"ALTER TABLE {tbl} ADD COLUMN owner_user_id VARCHAR(64)"))


async def get_db() -> AsyncSession:
    async with AsyncSessionLocal() as session:
        yield session
