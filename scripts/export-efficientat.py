"""Export EfficientAT mn10_as (MIT, Florian Schmid) to ONNX for the browser.

Only needed to regenerate public/models/ and src/ml/fixtures/mel-reference.json. Run from a clone of
https://github.com/fschmid56/EfficientAT with mn10_as_mAP_471.pt (from its releases) one directory up,
in a venv with torch, torchaudio, torchvision, onnx and onnxruntime:

    python /path/to/spectrometer/scripts/export-efficientat.py OUT_DIR

Writes to OUT:
  efficientat-mn10.onnx   mel (1, 1, 128, T) -> logits (1, 527), embedding (1, D)
  mel-basis.bin           float32 (128, 513) kaldi mel filter bank (fmin 0, fmax 15 kHz, 32 kHz, n_fft 1024)
  audioset-labels.json    527 display names
  mel-reference.json      waveform + expected log-mel for a unit test of the TypeScript frontend
"""
import csv
import json
import sys

import numpy as np
import torch
import torchaudio

OUT = sys.argv[1]
sys.path.insert(0, ".")
from models.mn.model import get_model  # noqa: E402
from models.preprocess import AugmentMelSTFT  # noqa: E402

model = get_model(num_classes=527, pretrained_name=None, width_mult=1.0)
state = torch.load("../mn10_as_mAP_471.pt", map_location="cpu", weights_only=True)
model.load_state_dict(state)
model.eval()

mel = AugmentMelSTFT(n_mels=128, sr=32000, win_length=800, hopsize=320, n_fft=1024)
mel.eval()


class Wrapper(torch.nn.Module):
    def __init__(self, m):
        super().__init__()
        self.m = m

    def forward(self, x):
        logits, emb = self.m(x)
        return logits, emb


wrapped = Wrapper(model).eval()
dummy = torch.randn(1, 1, 128, 400)
path = f"{OUT}/efficientat-mn10.onnx"
torch.onnx.export(
    wrapped,
    dummy,
    path,
    input_names=["mel"],
    output_names=["logits", "embedding"],
    dynamic_axes={"mel": {3: "frames"}},
    opset_version=17,
    dynamo=False,
)

# Verify ONNX vs PyTorch on a different length.
import onnxruntime as ort  # noqa: E402

sess = ort.InferenceSession(path, providers=["CPUExecutionProvider"])
test = torch.randn(1, 1, 128, 517)
with torch.no_grad():
    ref_logits, ref_emb = wrapped(test)
got_logits, got_emb = sess.run(None, {"mel": test.numpy()})
print("embedding dim", got_emb.shape)
print("max |logit diff|", float(np.abs(got_logits - ref_logits.numpy()).max()))
print("max |emb diff|", float(np.abs(got_emb - ref_emb.numpy()).max()))

# Mel filter bank exactly as AugmentMelSTFT builds it in eval mode.
basis, _ = torchaudio.compliance.kaldi.get_mel_banks(128, 1024, 32000, 0.0, mel.fmax, vtln_low=100.0, vtln_high=-500.0, vtln_warp_factor=1.0)
basis = torch.nn.functional.pad(basis, (0, 1), mode="constant", value=0)
assert basis.shape == (128, 513), basis.shape
basis.numpy().astype("<f4").tofile(f"{OUT}/mel-basis.bin")

with open("metadata/class_labels_indices.csv", newline="", encoding="utf-8") as f:
    rows = list(csv.DictReader(f))
labels = [r["display_name"] for r in sorted(rows, key=lambda r: int(r["index"]))]
assert len(labels) == 527
with open(f"{OUT}/audioset-labels.json", "w", encoding="utf-8") as f:
    json.dump(labels, f)

# Reference for the TypeScript frontend: 0.4 s at 32 kHz (two tones + noise burst).
rng = np.random.default_rng(1)
t = np.arange(12800) / 32000
wave = 0.3 * np.sin(2 * np.pi * 440 * t) + 0.1 * np.sin(2 * np.pi * 3100 * t)
wave[6000:7000] += 0.2 * rng.standard_normal(1000)
wave = wave.astype(np.float32)
with torch.no_grad():
    ref = mel(torch.from_numpy(wave)[None])[0].numpy()
with open(f"{OUT}/mel-reference.json", "w") as f:
    json.dump({"wave": [round(float(v), 7) for v in wave], "mel": [[round(float(v), 5) for v in row] for row in ref], "frames": ref.shape[1]}, f)
print("mel frames", ref.shape)

# Sanity check of the labels on the reference wave (tone).
with torch.no_grad():
    logits, _ = wrapped(mel(torch.from_numpy(np.tile(wave, 10))[None]).unsqueeze(1))
probs = torch.sigmoid(logits)[0]
top = torch.topk(probs, 5)
print("top labels for tones:", [(labels[i], round(float(p), 3)) for p, i in zip(top.values, top.indices)])
