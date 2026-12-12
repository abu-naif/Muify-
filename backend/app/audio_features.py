"""Lightweight acoustic feature extraction using ffmpeg + Python stdlib.

Extracts an 8-dimensional normalized vector describing a track's loudness,
dynamic range, brightness, bass/mid/treble balance, rhythmic pulse density,
and timbral steadiness. Runs without numpy, librosa, or ML runtimes so memory
and deployment footprint stay minimal.
"""
from __future__ import annotations

from array import array
import json
import logging
import math
from pathlib import Path
import shutil
import subprocess
import sys

log = logging.getLogger('muify.audio_features')

SAMPLE_RATE = 11025
ANALYSIS_SECONDS = 30
VECTOR_LEN = 8
_FRAME_SAMPLES = 512


def extract_features(audio_path: Path, duration: float = 0.0) -> list[float] | None:
    """Decode a short mono PCM slice via ffmpeg and compute an 8-float acoustic vector."""
    ffmpeg = shutil.which('ffmpeg')
    if not ffmpeg or not audio_path.is_file():
        return None
    start = 0.0
    if duration > 45.0:
        start = min(30.0, duration * 0.25)
    cmd = [
        ffmpeg, '-hide_banner', '-loglevel', 'error',
        '-protocol_whitelist', 'file,pipe',
        '-ss', f'{start:.1f}',
        '-t', str(ANALYSIS_SECONDS),
        '-i', str(audio_path),
        '-vn', '-ac', '1', '-ar', str(SAMPLE_RATE),
        '-f', 's16le', 'pipe:1',
    ]
    try:
        proc = subprocess.run(cmd, check=True, capture_output=True, timeout=20)
    except (OSError, subprocess.SubprocessError) as exc:
        log.debug('acoustic feature extraction skipped for %s: %s', audio_path.name, exc)
        return None
    raw = proc.stdout
    if len(raw) < _FRAME_SAMPLES * 4:
        return None
    # Trim trailing odd byte if any
    if len(raw) & 1:
        raw = raw[:-1]
    samples = array('h')
    samples.frombytes(raw)
    if sys.byteorder != 'little':
        samples.byteswap()
    return compute_vector_from_pcm(samples)


def compute_vector_from_pcm(samples: array | list[int]) -> list[float] | None:
    """Compute the 8-float normalized acoustic vector from 16-bit mono PCM samples."""
    total = len(samples)
    if total < _FRAME_SAMPLES * 2:
        return None
    inv_scale = 1.0 / 32768.0
    # 1-pole filter alphas at 11025 Hz:
    # Low-pass cutoff ~300 Hz, mid-pass upper cutoff ~2500 Hz
    alpha_low = 0.146
    alpha_mid = 0.588

    frame_rms: list[float] = []
    frame_zcr: list[float] = []
    low_energy = 0.0
    mid_energy = 0.0
    high_energy = 0.0
    total_energy = 0.0

    lp_low = 0.0
    lp_mid = 0.0
    prev = 0.0

    for offset in range(0, total - _FRAME_SAMPLES + 1, _FRAME_SAMPLES):
        sq_sum = 0.0
        crossings = 0
        for idx in range(offset, offset + _FRAME_SAMPLES):
            x = samples[idx] * inv_scale
            sq_sum += x * x
            if (x >= 0.0) != (prev >= 0.0):
                crossings += 1
            lp_low += alpha_low * (x - lp_low)
            lp_mid += alpha_mid * (x - lp_mid)
            mid_val = lp_mid - lp_low
            high_val = x - lp_mid
            low_energy += lp_low * lp_low
            mid_energy += mid_val * mid_val
            high_energy += high_val * high_val
            prev = x
        rms = math.sqrt(sq_sum / _FRAME_SAMPLES)
        frame_rms.append(rms)
        frame_zcr.append(crossings / _FRAME_SAMPLES)
        total_energy += sq_sum

    if not frame_rms or total_energy <= 1e-12:
        return None

    n_frames = len(frame_rms)
    mean_rms = sum(frame_rms) / n_frames
    rms_var = sum((r - mean_rms) ** 2 for r in frame_rms) / n_frames
    rms_std = math.sqrt(rms_var)
    mean_zcr = sum(frame_zcr) / n_frames

    # Onset flux: positive frame-to-frame RMS jumps
    flux = [max(0.0, frame_rms[i] - frame_rms[i - 1]) for i in range(1, n_frames)]
    mean_flux = sum(flux) / len(flux) if flux else 0.0
    flux_threshold = mean_flux * 1.6 + 1e-4
    onsets = sum(1 for f in flux if f > flux_threshold)
    duration_sec = total / SAMPLE_RATE
    onsets_per_sec = onsets / max(duration_sec, 0.5)

    band_sum = low_energy + mid_energy + high_energy + 1e-12
    low_ratio = low_energy / band_sum
    mid_ratio = mid_energy / band_sum
    high_ratio = high_energy / band_sum

    # Normalize each feature smoothly into [0, 1]
    energy_norm = _clamp(mean_rms * 3.2)
    dynamics_norm = _clamp((rms_std / (mean_rms + 1e-4)) * 1.2)
    zcr_norm = _clamp(mean_zcr * 3.0)
    tempo_proxy = _clamp(onsets_per_sec / 6.0)
    steadiness = _clamp(1.0 - (mean_flux / (mean_rms + 1e-4)) * 2.5)

    return [
        round(energy_norm, 4),
        round(dynamics_norm, 4),
        round(zcr_norm, 4),
        round(_clamp(low_ratio), 4),
        round(_clamp(mid_ratio), 4),
        round(_clamp(high_ratio), 4),
        round(tempo_proxy, 4),
        round(steadiness, 4),
    ]


def serialize_vector(vector: list[float] | tuple[float, ...] | None) -> str:
    if not vector or len(vector) != VECTOR_LEN:
        return ''
    return json.dumps([round(float(v), 4) for v in vector], separators=(',', ':'))


def parse_vector(raw: str | None) -> tuple[float, ...] | None:
    if not raw:
        return None
    try:
        parsed = json.loads(raw)
    except (TypeError, ValueError):
        return None
    if not isinstance(parsed, list) or len(parsed) != VECTOR_LEN:
        return None
    try:
        return tuple(float(v) for v in parsed)
    except (TypeError, ValueError):
        return None


def cosine_similarity(a: tuple[float, ...] | None, b: tuple[float, ...] | None) -> float:
    """Return cosine similarity in [0.0, 1.0] for two non-negative acoustic vectors."""
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = 0.0
    norm_a = 0.0
    norm_b = 0.0
    for x, y in zip(a, b):
        dot += x * y
        norm_a += x * x
        norm_b += y * y
    denom = math.sqrt(norm_a * norm_b)
    if denom <= 1e-12:
        return 0.0
    return _clamp(dot / denom)


def blend_vectors(weighted: list[tuple[tuple[float, ...], float]]) -> tuple[float, ...] | None:
    """Compute a weighted average acoustic vector from (vector, weight) pairs."""
    valid = [(vec, w) for vec, w in weighted if vec and len(vec) == VECTOR_LEN and w > 0]
    if not valid:
        return None
    total_w = sum(w for _, w in valid)
    if total_w <= 0:
        return None
    acc = [0.0] * VECTOR_LEN
    for vec, w in valid:
        for i, v in enumerate(vec):
            acc[i] += v * w
    return tuple(v / total_w for v in acc)


def _clamp(value: float) -> float:
    if not math.isfinite(value):
        return 0.0
    if value < 0.0:
        return 0.0
    if value > 1.0:
        return 1.0
    return value
