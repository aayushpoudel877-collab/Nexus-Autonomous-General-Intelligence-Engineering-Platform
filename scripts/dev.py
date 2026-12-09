"""Run NEXUS locally without Docker: migrations, API on :8000 and web app on :3000.

Needs PostgreSQL 16 (for example from https://www.postgresql.org/download/ or
`winget install PostgreSQL.PostgreSQL.16`) and Node.js 22. Put the connection in .env:

    DATABASE_URL=postgresql+asyncpg://USER:PASSWORD@localhost:5432/nexus

then run `python scripts/dev.py`. Ctrl+C stops everything. The sandbox execution and
workflow orchestrator workers are not started; use docker compose when you need them.
"""
import asyncio
import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from sqlalchemy.exc import SQLAlchemyError

from services.api.app.core.config import get_settings


async def _check_database(url: str) -> None:
    from sqlalchemy import text
    from sqlalchemy.ext.asyncio import create_async_engine

    engine = create_async_engine(url)
    try:
        async with engine.connect() as conn:
            await conn.execute(text("select 1"))
    finally:
        await engine.dispose()


def _stop(proc: subprocess.Popen) -> None:
    if proc.poll() is not None:
        return
    if os.name == "nt":
        # npm starts node as a child; terminate() alone would leave it holding the port.
        subprocess.run(["taskkill", "/T", "/F", "/PID", str(proc.pid)], capture_output=True, check=False)
    else:
        proc.terminate()


def main() -> int:
    os.chdir(ROOT)  # settings read .env from the working directory
    url = get_settings().database_url
    if not url.startswith("postgresql"):
        print("DATABASE_URL must point at PostgreSQL; see the top of scripts/dev.py.")
        return 1
    try:
        asyncio.run(_check_database(url))
    except (OSError, SQLAlchemyError) as exc:
        print(f"Can't connect to PostgreSQL ({type(exc).__name__}: {exc}).")
        print("Check that it is running and that DATABASE_URL in .env is correct.")
        return 1

    npm = shutil.which("npm")
    if not npm:
        print("npm not found: install Node.js 22 or newer.")
        return 1

    subprocess.run([sys.executable, "-m", "alembic", "upgrade", "head"], check=True)
    web = ROOT / "apps" / "web"
    if not (web / "node_modules").exists():
        subprocess.run([npm, "install", "--no-audit", "--no-fund"], cwd=web, check=True)

    procs = [
        subprocess.Popen([sys.executable, "-m", "uvicorn", "services.api.app.main:app", "--port", "8000"]),
        subprocess.Popen([npm, "run", "dev", "--", "-p", "3000"], cwd=web),
    ]
    print("NEXUS is starting: web http://localhost:3000, API docs http://localhost:8000/docs")
    try:
        procs[0].wait()
    except KeyboardInterrupt:
        pass
    finally:
        for proc in procs:
            _stop(proc)
    return 0


if __name__ == "__main__":
    sys.exit(main())
