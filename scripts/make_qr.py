"""Generate the USDT donation QR and check its payload at three sizes."""

from pathlib import Path
from tempfile import TemporaryDirectory

import cv2
import segno


ADDRESS = "0x53f8491377c8fd49248585ac845c95ac35c221ec"
OUTPUT = Path(__file__).resolve().parents[1] / "img" / "usdt-qr.png"


def main():
    OUTPUT.parent.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=OUTPUT.parent) as temp:
        png = Path(temp) / OUTPUT.name
        segno.make_qr(ADDRESS, error="m", boost_error=False).save(
            png, scale=16, border=4, dark="black", light="white"
        )
        image = cv2.imread(str(png))
        if image is None:
            raise SystemExit("OpenCV could not read the generated QR.")
        detector = cv2.QRCodeDetector()
        height, width = image.shape[:2]
        for divisor in (1, 2, 4):
            resized = cv2.resize(image, (width // divisor, height // divisor), interpolation=cv2.INTER_AREA)
            decoded, _, _ = detector.detectAndDecode(resized)
            if decoded != ADDRESS:
                raise SystemExit(f"QR at 1/{divisor} size did not match the donation address.")
            print(f"QR at 1/{divisor} size: exact address match.")
        png.replace(OUTPUT)


if __name__ == "__main__":
    main()
