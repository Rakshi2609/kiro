"""Generates real binary demo fixture files (.wav, .png, .pdf) for the 5-case hackathon demo."""
import io
import math
import struct
import wave
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont


FIXTURES_DIR = Path(__file__).resolve().parents[1] / "fixtures"
FIXTURES_DIR.mkdir(parents=True, exist_ok=True)


def create_wav_fixture(path: Path) -> None:
    sample_rate = 16000
    duration_s = 1.5
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        frames = bytearray()
        for i in range(int(sample_rate * duration_s)):
            val = int(4000 * math.sin(2 * math.pi * 440.0 * (i / sample_rate)))
            frames.extend(struct.pack("<h", val))
        wf.writeframes(bytes(frames))


def create_chit_image(path: Path) -> None:
    img = Image.new("RGB", (640, 420), color=(250, 246, 232))
    draw = ImageDraw.Draw(img)
    # Notebook ruling lines
    for y in range(60, 400, 42):
        draw.line([(20, y), (620, y)], fill=(195, 215, 235), width=2)
    draw.line([(75, 20), (75, 400)], fill=(230, 150, 150), width=2)

    font = ImageFont.load_default()
    lines = [
        "MEHTA DAILY NEEDS - CHIT #402",
        "---------------------------------",
        "1) 4 pack  Amul Butter 500g",
        "2) 6 pkt   Surf Excel 1kg",
        "3) 5 pack  Red Label Chai Patti 250g",
        "   (Subah bhej dena)",
    ]
    y = 32
    for line in lines:
        draw.text((92, y), line, fill=(28, 36, 68), font=font)
        y += 42
    img.save(path, format="PNG")


def create_pdf_po(path: Path) -> None:
    """Writes a minimal valid single-page PDF containing a formal PO exceeding Vikram Gupta's credit."""
    text_lines = [
        "PURCHASE ORDER #PO-2026-881",
        "Buyer: Gupta Traders (Vikram Gupta)",
        "Item 1: 100 Maggi 48 peti",
        "Item 2: 50 Fortune 5L jar",
        "Expected Total: Rs. 1,00,500",
    ]
    stream_cmds = ["BT", "/F1 12 Tf", "50 740 Td", "18 TL"]
    for idx, ln in enumerate(text_lines):
        escaped = ln.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
        if idx == 0:
            stream_cmds.append(f"({escaped}) Tj")
        else:
            stream_cmds.append(f"T* ({escaped}) Tj")
    stream_cmds.append("ET")
    stream_bytes = "\n".join(stream_cmds).encode("latin-1")

    objs = [
        b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
        b"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
        f"4 0 obj\n<< /Length {len(stream_bytes)} >>\nstream\n".encode("latin-1")
        + stream_bytes
        + b"\nendstream\nendobj\n",
        b"5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    ]

    buf = io.BytesIO()
    buf.write(b"%PDF-1.4\n")
    offsets = [0]
    for obj in objs:
        offsets.append(buf.tell())
        buf.write(obj)
    xref_pos = buf.tell()
    buf.write(f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode("latin-1"))
    for off in offsets[1:]:
        buf.write(f"{off:010d} 00000 n \n".encode("latin-1"))
    buf.write(
        f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("latin-1")
    )
    path.write_bytes(buf.getvalue())


if __name__ == "__main__":
    create_wav_fixture(FIXTURES_DIR / "case2_marathi_voice.wav")
    create_chit_image(FIXTURES_DIR / "case3_handwritten_chit.png")
    create_pdf_po(FIXTURES_DIR / "case5_purchase_order.pdf")
    print(f"Generated multimodal fixtures in {FIXTURES_DIR}")
