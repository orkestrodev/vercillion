FROM python:3.12-slim

WORKDIR /app

RUN pip install --no-cache-dir psycopg[binary]==3.2.3 httpx==0.27.2 boto3==1.35.99

COPY verify_ledger.py /app/verify_ledger.py

CMD ["python", "/app/verify_ledger.py"]
