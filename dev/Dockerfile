FROM python:3.12-slim
WORKDIR /app
RUN pip install --no-cache-dir fastapi==0.166.0 uvicorn==0.56.0
CMD ["python","-B","-m","uvicorn","fixture:app","--host","0.0.0.0","--port","8000","--no-access-log"]
