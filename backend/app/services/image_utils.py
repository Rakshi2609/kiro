import io
import mimetypes
from typing import Any, Optional
from PIL import Image, ImageOps


MAX_VISION_DIM = 1600


def infer_media_mime(filename: Optional[str], declared_mime: Optional[str], fallback: str = "image/jpeg") -> str:
    if declared_mime and declared_mime != "application/octet-stream":
        return declared_mime
    if filename:
        guessed, _ = mimetypes.guess_type(filename)
        if guessed:
            return guessed
    return fallback


def normalize_image_for_vision(
    image_bytes: bytes,
    *,
    filename: Optional[str] = None,
    media_mime: Optional[str] = None,
) -> tuple[bytes, str, dict[str, Any]]:
    """
    Normalizes uploaded chit/bill photos for Gemini Vision:
      - Fixes EXIF phone-camera rotation
      - Downscales oversized photos (>1600px) to reduce latency/payload
      - Flags very low-resolution images (<200px) with a quality warning
    """
    resolved_mime = infer_media_mime(filename, media_mime, fallback="image/jpeg")
    try:
        with Image.open(io.BytesIO(image_bytes)) as img:
            img = ImageOps.exif_transpose(img)
            orig_w, orig_h = img.size
            low_res_warning = min(orig_w, orig_h) < 180

            if max(orig_w, orig_h) > MAX_VISION_DIM:
                img.thumbnail((MAX_VISION_DIM, MAX_VISION_DIM), Image.Resampling.LANCZOS)

            if img.mode not in ("RGB", "L"):
                img = img.convert("RGB")

            out_buf = io.BytesIO()
            if resolved_mime == "image/png":
                img.save(out_buf, format="PNG", optimize=True)
                out_mime = "image/png"
            else:
                img.save(out_buf, format="JPEG", quality=88, optimize=True)
                out_mime = "image/jpeg"

            return (
                out_buf.getvalue(),
                out_mime,
                {
                    "width": img.size[0],
                    "height": img.size[1],
                    "original_size": [orig_w, orig_h],
                    "low_res_warning": low_res_warning,
                    "normalized": True,
                },
            )
    except Exception:
        return (
            image_bytes,
            resolved_mime,
            {"normalized": False, "low_res_warning": False},
        )
