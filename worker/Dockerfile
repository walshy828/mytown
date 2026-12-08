FROM denoland/deno:bin AS deno

FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app

# yt-dlp needs a JavaScript runtime (deno) for YouTube, and curl-cffi for browser impersonation.
COPY --from=deno /deno /usr/local/bin/deno

# OCR for scanned PDFs (textutil.extract_pdf): pdftoppm renders pages, Tesseract reads them.
# tesseract-ocr-osd lets Tesseract detect and fix rotated pages.
RUN apt-get update \
 && apt-get install -y --no-install-recommends poppler-utils tesseract-ocr tesseract-ocr-eng tesseract-ocr-osd \
 && rm -rf /var/lib/apt/lists/*

COPY pyproject.toml ./
COPY towndigest ./towndigest
RUN pip install --no-cache-dir . "yt-dlp[default,curl-cffi]"

# towns/ and db/migrations/ are mounted by docker-compose
EXPOSE 8077
# YouTube changes often: pick up the latest yt-dlp on every start, then serve.
CMD ["sh", "-c", "pip install --no-cache-dir -q -U 'yt-dlp[default,curl-cffi]' || true; exec towndigest serve"]
