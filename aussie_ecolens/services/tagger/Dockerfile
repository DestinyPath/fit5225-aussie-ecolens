FROM python:3.12-slim

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    libgl1 \
    libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

# Cloud Run has no GPU — install CPU-only PyTorch first (avoids huge CUDA wheels).
RUN pip install --no-cache-dir torch torchvision --index-url https://download.pytorch.org/whl/cpu

# SpeciesNet model.pt (course) unpickles onnx2torch layers; pin onnx to a binary wheel.
RUN pip install --no-cache-dir "onnx>=1.17.0" "onnx2torch>=1.5.15"

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

ENV MODEL_DIR=/models
ENV PORT=8080
ENV TAGGER_FORCE_CPU=1

EXPOSE 8080

CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8080"]
