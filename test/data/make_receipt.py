from PIL import Image, ImageDraw, ImageFont
img = Image.new("RGB", (900, 1300), "white")
d = ImageDraw.Draw(img)
f  = ImageFont.truetype("/usr/share/fonts/TTF/dejavu/DejaVuSans.ttf", 56)
fs = ImageFont.truetype("/usr/share/fonts/TTF/dejavu/DejaVuSans.ttf", 34)
lines = [
    ("ACME MARKET", f),
    ("123 MAIN STREET", fs),
    ("ANYTOWN, USA  55505", fs),
    ("", fs),
    ("CEREAL", fs),
    ("MILK", fs),
    ("BREAD", fs),
    ("EGGS", fs),
    ("", fs),
    ("SUBTOTAL   $ 39.10", fs),
    ("SALES TAX  $ 3.25", fs),
    ("TOTAL      $ 42.35", f),
    ("10/06/2026  14:27", fs),
    ("PAYMENT   VISA 8912", fs),
    ("THANK YOU", f),
]
y = 90
for txt, font in lines:
    if txt.strip():
        d.text((90, y), txt, fill="black", font=font)
    y += 92
img.save("/home/johnathanr/projects/moneyvault/test/data/receipt.png")
print("saved receipt.png")