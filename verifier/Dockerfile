FROM python:3.12-slim

WORKDIR /app

RUN pip install --no-cache-dir psycopg[binary]==3.2.3 httpx==0.27.2

COPY verify_ledger.py /app/verify_ledger.py

CMD ["python", "/app/verify_ledger.py"]
