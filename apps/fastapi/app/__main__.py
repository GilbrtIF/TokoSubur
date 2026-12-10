"""Allow `python -m app` to start the unified FastAPI server on port 8000."""

import uvicorn

from app.data_processing.core.settings import settings

if __name__ == "__main__":
    uvicorn.run("app.main:app", host=settings.host, port=settings.port, reload=False)
