"""Generate a local silent MP3 with a 1024x1024 high-frequency embedded cover for UI verification."""
import struct
import zlib
from pathlib import Path

SIZE = 1024


def make_png():
    rows = bytearray()
    for y in range(SIZE):
        rows.append(0)  # filter type None
        for x in range(SIZE):
            # 4px fine stripes + concentric rings + border to reveal downsampling blur
            stripe = ((x // 4) + (y // 4)) % 2
            r, g, b = (235, 245, 250) if stripe else (22, 60, 70)
            d = ((x - SIZE / 2) ** 2 + (y - SIZE / 2) ** 2) ** 0.5
            if abs(d - 300) < 3 or abs(d - 180) < 3:
                r, g, b = 255, 90, 40
            if x < 6 or y < 6 or x > SIZE - 7 or y > SIZE - 7:
                r, g, b = 255, 255, 255
            rows.extend((r, g, b))

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", SIZE, SIZE, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(rows), 6)) + chunk(b"IEND", b"")


def synchsafe(n):
    return bytes(((n >> 21) & 0x7F, (n >> 14) & 0x7F, (n >> 7) & 0x7F, n & 0x7F))


def frame(fid, payload):
    return fid + struct.pack(">I", len(payload)) + b"\x00\x00" + payload


def main():
    png = make_png()
    tag_body = (
        frame(b"TIT2", b"\x03" + "封面清晰度测试".encode("utf-16-be"))
        + frame(b"TPE1", b"\x03" + "古四音乐".encode("utf-16-be"))
        + frame(b"APIC", b"\x03image/png\x00\x03" + "cover.png".encode("latin1") + b"\x00" + png)
    )
    id3 = b"ID3\x03\x00\x00" + synchsafe(len(tag_body)) + tag_body
    mp3 = b"\xff\xfb\x90\x64" + b"\x00" * 413
    folder = Path(__file__).parent
    out = folder / "repro_cover.mp3"
    out.write_bytes(id3 + mp3 * 80)
    (folder / "repro_cover.png").write_bytes(png)
    import wave
    with wave.open(str(folder / "repro_silent.wav"), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(44100)
        w.writeframes(b"\x00\x00" * 44100 * 3)
    print(f"WROTE {out} bytes={out.stat().st_size} png={SIZE}x{SIZE}")


if __name__ == "__main__":
    main()
