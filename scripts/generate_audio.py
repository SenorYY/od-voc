"""
Batch-generate natural English MP3 audio files for WordQuest using edge-tts.

Usage:
  pip install edge-tts
  python scripts/generate_audio.py
"""

import asyncio
import os
import re
from pathlib import Path
import edge_tts

VOICE = "en-US-AriaNeural"  # Natural, friendly American English teacher voice
BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
AUDIO_DIR = BASE_DIR / "audio"

# Matches: w("id", "word", [...], "pos", "emoji", "definition", "sentence")
ENTRY_PATTERN = re.compile(
    r'w\(\s*"([^"]+)"\s*,\s*"([^"]+)"\s*,\s*\[[^\]]+\]\s*,\s*"[^"]+"\s*,\s*"[^"]+"\s*,\s*"([^"]+)"\s*,\s*"([^"]+)"\s*\)'
)


def collect_entries():
    entries = []
    for path in sorted(DATA_DIR.glob("od*.js")):
        text = path.read_text(encoding="utf-8")
        for match in ENTRY_PATTERN.finditer(text):
            word_id, word, definition, sentence = match.groups()
            entries.append((word_id, word, definition, sentence))
    return entries


async def synthesize(sem, text, out_path):
    if out_path.exists() and out_path.stat().st_size > 0:
        return False
    async with sem:
        communicate = edge_tts.Communicate(text, VOICE)
        await communicate.save(str(out_path))
        return True


async def main():
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    entries = collect_entries()
    print(f"Found {len(entries)} vocabulary entries.")

    sem = asyncio.Semaphore(5)  # Limit concurrent requests
    tasks = []
    for word_id, word, definition, sentence in entries:
        tasks.append(synthesize(sem, word, AUDIO_DIR / f"{word_id}.mp3"))
        tasks.append(synthesize(sem, sentence, AUDIO_DIR / f"{word_id}-s.mp3"))
        tasks.append(synthesize(sem, definition, AUDIO_DIR / f"{word_id}-d.mp3"))

    results = await asyncio.gather(*tasks, return_exceptions=True)
    created = sum(1 for r in results if r is True)
    errors = [r for r in results if isinstance(r, Exception)]
    print(f"Done! Created {created} new MP3 files in {AUDIO_DIR}.")
    if errors:
        print(f"Warnings: {len(errors)} files failed (re-run script to retry).")


if __name__ == "__main__":
    asyncio.run(main())
