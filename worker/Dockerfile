FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app

COPY pyproject.toml ./
COPY towndigest ./towndigest
RUN pip install --no-cache-dir .

# towns/ and db/migrations/ are mounted by docker-compose
EXPOSE 8077
CMD ["towndigest", "serve"]
