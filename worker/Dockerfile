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

# Word and PowerPoint files are turned into PDFs before reading (towndigest/office.py). Writer and Impress only, no
# desktop; Carlito and Caladea have the same widths as Calibri and Cambria, so page breaks stay close to Word's.
RUN apt-get update \
 && apt-get install -y --no-install-recommends libreoffice-writer-nogui libreoffice-impress-nogui \
      fonts-liberation fonts-crosextra-carlito fonts-crosextra-caladea \
 && rm -rf /var/lib/apt/lists/*

# Build context is the repo root (so towns/ and db/migrations/ are baked in and a GitHub URL context works).
COPY worker/pyproject.toml worker/constraints.txt ./
COPY worker/towndigest ./towndigest
RUN pip install --no-cache-dir -c constraints.txt . "yt-dlp[default,curl-cffi]"

COPY towns /app/towns
COPY db/migrations /app/db/migrations
EXPOSE 8077
# YouTube changes often: pick up the latest yt-dlp on every start, then serve.
CMD ["sh", "-c", "pip install --no-cache-dir -q -U 'yt-dlp[default,curl-cffi]' || true; exec towndigest serve"]
