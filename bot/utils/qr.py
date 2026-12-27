"""Branded QR code generator for subscription links and VPN configs."""

from __future__ import annotations

import io
import qrcode
from PIL import Image, ImageDraw


def generate_qr_png(data: str, brand: str = "VPN SUBSCRIPTION") -> bytes:
    """Generate a crisp, styled PNG QR code image in memory."""
    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=10,
        border=3,
    )
    qr.add_data(data)
    qr.make(fit=True)
    qr_img = qr.make_image(fill_color="#0f172a", back_color="#ffffff").convert("RGB")

    w, h = qr_img.size
    header_h = 44
    canvas = Image.new("RGB", (w, h + header_h), "#0f172a")
    canvas.paste(qr_img, (0, header_h))

    draw = ImageDraw.Draw(canvas)
    # Subtle header accent bar
    draw.rectangle([(0, 0), (w, header_h)], fill="#1d4ed8")
    label = (brand[:32] if brand else "VPN CONFIG").encode("ascii", "ignore").decode("ascii").strip() or "VPN CONFIG"
    text_w = len(label) * 7
    draw.text((max(12, (w - text_w) // 2), 14), label, fill="#ffffff")

    buf = io.BytesIO()
    canvas.save(buf, format="PNG", optimize=True)
    return buf.getvalue()
