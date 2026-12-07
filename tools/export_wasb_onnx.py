"""Convert the WASB tennis ball-tracking model (PyTorch) to ONNX for the browser.

WASB: https://github.com/nttcom/WASB-SBDT (MIT). Weights: the "WASB / Tennis" link in MODEL_ZOO.md.

Usage (from the CourtSense folder):
    tools/.venv/bin/python -I tools/export_wasb_onnx.py          # export FP32 + FP16, then check both
Needs: torch onnx onnxruntime onnxscript onnxconverter-common pyyaml numpy
Input  "frames":   float32 [1, 9, 288, 512] — 3 consecutive RGB frames, ImageNet-normalised, stacked on channels
Output "heatmaps": float32 [1, 3, 288, 512] — ball probability per pixel for each of the 3 frames (sigmoid applied)
"""

from __future__ import annotations

import argparse
import importlib.util
import sys
from pathlib import Path

import numpy as np
import torch
import yaml

TOOLS = Path(__file__).resolve().parent
ROOT = TOOLS.parent
WASB_DIR = TOOLS / "wasb"
WEIGHTS = TOOLS / "weights" / "wasb_tennis.pth.tar"
OUT = ROOT / "public" / "models" / "wasb_tennis.onnx"
OUT_FP16 = ROOT / "public" / "models" / "wasb_tennis_fp16.onnx"


def load_hrnet_class():
    spec = importlib.util.spec_from_file_location("wasb_hrnet", WASB_DIR / "hrnet.py")
    if spec is None or spec.loader is None:
        sys.exit(f"Missing {WASB_DIR / 'hrnet.py'}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.HRNet


def load_state_dict(path: Path) -> dict[str, torch.Tensor]:
    # weights_only=True: refuse to execute arbitrary pickled code from the download.
    ckpt = torch.load(path, map_location="cpu", weights_only=True)
    for key in ("model_state_dict", "state_dict", "model"):
        if isinstance(ckpt, dict) and key in ckpt and isinstance(ckpt[key], dict):
            ckpt = ckpt[key]
            break
    return {k.removeprefix("module."): v for k, v in ckpt.items()}


class BrowserWasb(torch.nn.Module):
    """Wraps HRNet so the browser gets probabilities for the full-resolution scale directly."""

    def __init__(self, net: torch.nn.Module):
        super().__init__()
        self.net = net

    def forward(self, frames: torch.Tensor) -> torch.Tensor:
        return torch.sigmoid(self.net(frames)[0])


class AttrDict(dict):
    """WASB's model code reads config both as cfg['KEY'] and cfg.KEY."""

    def __getattr__(self, name):
        try:
            return self[name]
        except KeyError as e:
            raise AttributeError(name) from e


def to_attrdict(value):
    if isinstance(value, dict):
        return AttrDict({k: to_attrdict(v) for k, v in value.items()})
    if isinstance(value, list):
        return [to_attrdict(v) for v in value]
    return value


def build_model() -> BrowserWasb:
    cfg = to_attrdict(yaml.safe_load((WASB_DIR / "wasb.yaml").read_text()))
    net = load_hrnet_class()(cfg)
    state = load_state_dict(WEIGHTS)
    missing, unexpected = net.load_state_dict(state, strict=False)
    if missing:
        sys.exit(f"Weights are missing {len(missing)} tensors, e.g. {missing[:3]}")
    if unexpected:
        print(f"note: ignoring {len(unexpected)} extra tensors, e.g. {unexpected[:3]}")
    return BrowserWasb(net).eval()


def export(model: BrowserWasb) -> None:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    dummy = torch.randn(1, 9, 288, 512)
    torch.onnx.export(
        model,
        (dummy,),
        str(OUT),
        input_names=["frames"],
        output_names=["heatmaps"],
        opset_version=17,
        dynamo=False,
    )
    print(f"wrote {OUT.relative_to(ROOT)} ({OUT.stat().st_size / 1e6:.1f} MB)")


def export_fp16() -> None:
    """Half-precision weights and maths for faster GPU inference; input/output stay float32."""
    import onnx
    from onnxconverter_common import float16

    fp16 = float16.convert_float_to_float16(onnx.load(str(OUT)), keep_io_types=True)
    onnx.save(fp16, str(OUT_FP16))
    print(f"wrote {OUT_FP16.relative_to(ROOT)} ({OUT_FP16.stat().st_size / 1e6:.1f} MB)")


def check_file(model: BrowserWasb, path: Path, tolerance: float) -> None:
    import onnxruntime as ort

    rng = np.random.default_rng(0)
    x = rng.standard_normal((1, 9, 288, 512)).astype(np.float32)
    with torch.no_grad():
        expected = model(torch.from_numpy(x)).numpy()
    session = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
    got = session.run(["heatmaps"], {"frames": x})[0]
    diff = float(np.abs(expected - got).max())
    print(f"{path.name} vs PyTorch: output {got.shape}, max abs difference {diff:.2e} (allowed {tolerance:.0e})")
    if diff > tolerance:
        sys.exit(f"FAIL: {path.name} does not match PyTorch")
    print(f"PASS: {path.name} matches PyTorch")


def check(model: BrowserWasb) -> None:
    check_file(model, OUT, 1e-3)
    if OUT_FP16.exists():
        # Heatmaps are probabilities in 0–1; half precision is expected to differ by up to ~1%.
        check_file(model, OUT_FP16, 2e-2)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--check", action="store_true", help="only compare an existing ONNX file against PyTorch")
    args = parser.parse_args()
    model = build_model()
    if not args.check:
        export(model)
        export_fp16()
    check(model)


if __name__ == "__main__":
    main()
