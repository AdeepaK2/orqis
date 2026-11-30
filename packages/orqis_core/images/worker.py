"""Image generation worker: runs inside .orqis/image-venv, never imported by the engine.

Stable Diffusion-style text-to-image on ONNX Runtime + DirectML, with numpy only (no torch, no
diffusers): CLIP tokenizer -> text encoder -> UNet with an Euler sampler -> VAE decoder.

Protocol: one JSON object per line.
  stdin  {"id", "cmd": "ping" | "generate" | "release" | "quit", ...}
  stdout {"id", "event": "ready" | "pong" | "loading" | "progress" | "done" | "released" | "error", ...}
The engine runs one command at a time and kills the process to cancel.
"""

from __future__ import annotations

import gc
import json
import os
import sys
import time
import traceback

import numpy as np

PROVIDERS = ["DmlExecutionProvider", "CPUExecutionProvider"]


def emit(**event) -> None:
    sys.stdout.write(json.dumps(event) + "\n")
    sys.stdout.flush()


# ---- tokenizer ----------------------------------------------------------------------------------
def clip_tokenizer(folder: str):
    """CLIP BPE tokenizer built from vocab.json + merges.txt (the construction transformers uses)."""
    from tokenizers import Regex, Tokenizer, models, normalizers, pre_tokenizers

    with open(os.path.join(folder, "vocab.json"), encoding="utf-8") as f:
        vocab = json.load(f)
    bpe = models.BPE.from_file(os.path.join(folder, "vocab.json"), os.path.join(folder, "merges.txt"),
                               unk_token="<|endoftext|>", end_of_word_suffix="</w>", continuing_subword_prefix="",
                               fuse_unk=False)
    tok = Tokenizer(bpe)
    tok.normalizer = normalizers.Sequence([normalizers.NFC(), normalizers.Replace(Regex(r"\s+"), " "), normalizers.Lowercase()])
    tok.pre_tokenizer = pre_tokenizers.Sequence([
        pre_tokenizers.Split(Regex(r"'s|'t|'re|'ve|'m|'ll|'d|[\p{L}]+|[\p{N}]|[^\s\p{L}\p{N}]+"), behavior="removed", invert=True),
        pre_tokenizers.ByteLevel(add_prefix_space=False),
    ])
    pad = "<|endoftext|>"
    special = os.path.join(folder, "special_tokens_map.json")
    if os.path.exists(special):
        with open(special, encoding="utf-8") as f:
            p = json.load(f).get("pad_token", pad)
        pad = p["content"] if isinstance(p, dict) else p
    bos, eos, pad_id = vocab["<|startoftext|>"], vocab["<|endoftext|>"], vocab.get(pad, vocab["<|endoftext|>"])

    def encode(text: str, length: int = 77) -> list[int]:
        ids = [bos, *tok.encode(text).ids[: length - 2], eos]
        return ids + [pad_id] * (length - len(ids))

    return encode


# ---- pipeline -----------------------------------------------------------------------------------
class Pipeline:
    def __init__(self, folder: str) -> None:
        import onnxruntime as ort

        ort.set_default_logger_severity(3)
        self.folder = folder
        opts = ort.SessionOptions()
        opts.enable_mem_pattern = False  # required by the DirectML provider
        opts.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
        self.text_encoder = ort.InferenceSession(os.path.join(folder, "text_encoder", "model.onnx"), opts, providers=PROVIDERS)
        self.unet = ort.InferenceSession(os.path.join(folder, "unet", "model.onnx"), opts, providers=PROVIDERS)
        self.vae = ort.InferenceSession(os.path.join(folder, "vae_decoder", "model.onnx"), opts, providers=PROVIDERS)
        self.device = "DirectML" if "DmlExecutionProvider" in self.unet.get_providers() else "CPU"
        self.encode = clip_tokenizer(os.path.join(folder, "tokenizer"))
        with open(os.path.join(folder, "scheduler", "scheduler_config.json"), encoding="utf-8") as f:
            self.sched = json.load(f)
        self.scaling = 0.18215
        vae_cfg = os.path.join(folder, "vae_decoder", "config.json")
        if os.path.exists(vae_cfg):
            with open(vae_cfg, encoding="utf-8") as f:
                self.scaling = float(json.load(f).get("scaling_factor") or self.scaling)
        self.ids_dtype = np.int32 if "int32" in self.text_encoder.get_inputs()[0].type else np.int64
        t_in = next(i for i in self.unet.get_inputs() if i.name == "timestep")
        self.t_dtype = np.int64 if "int64" in t_in.type else np.float16 if "float16" in t_in.type else np.float32
        self.t_scalar = len(t_in.shape) == 0
        self.f_dtype = np.float16 if "float16" in self.unet.get_inputs()[0].type else np.float32
        n = int(self.sched.get("num_train_timesteps", 1000))
        b0, b1 = float(self.sched.get("beta_start", 0.00085)), float(self.sched.get("beta_end", 0.012))
        if self.sched.get("beta_schedule", "scaled_linear") == "scaled_linear":
            betas = np.linspace(b0 ** 0.5, b1 ** 0.5, n, dtype=np.float64) ** 2
        else:
            betas = np.linspace(b0, b1, n, dtype=np.float64)
        acp = np.cumprod(1.0 - betas)
        self.train_sigmas = ((1 - acp) / acp) ** 0.5
        self.n_train = n

    def timesteps(self, steps: int) -> np.ndarray:
        n, spacing = self.n_train, self.sched.get("timestep_spacing", "leading")
        if spacing == "trailing":
            return np.round(np.arange(n, 0, -n / steps)) - 1
        if spacing == "linspace":
            return np.linspace(0, n - 1, steps)[::-1].round()
        ratio = n // steps  # leading
        return (np.arange(0, steps) * ratio).round()[::-1] + int(self.sched.get("steps_offset", 0))

    def embed(self, prompts: list[str]) -> np.ndarray:
        ids = np.array([self.encode(p) for p in prompts], dtype=self.ids_dtype)
        return self.text_encoder.run(None, {"input_ids": ids})[0].astype(self.f_dtype)

    def generate(self, prompt: str, negative: str, width: int, height: int, steps: int, guidance: float, seed: int,
                 on_step) -> np.ndarray:
        cfg = guidance > 1.0
        emb = self.embed([negative or "", prompt] if cfg else [prompt])
        ts = self.timesteps(steps).astype(np.float64)
        sigmas = np.append(np.interp(ts, np.arange(self.n_train), self.train_sigmas), 0.0)
        rng = np.random.default_rng(seed)
        x = rng.standard_normal((1, 4, height // 8, width // 8)) * float((sigmas[0] ** 2 + 1) ** 0.5)
        v_pred = self.sched.get("prediction_type", "epsilon") == "v_prediction"
        for i, t in enumerate(ts):
            s, s_next = sigmas[i], sigmas[i + 1]
            x_in = x / ((s ** 2 + 1) ** 0.5)
            batch = np.concatenate([x_in, x_in]) if cfg else x_in
            t_arr = np.array(t, dtype=self.t_dtype) if self.t_scalar else np.full((batch.shape[0],), t, dtype=self.t_dtype)
            out = self.unet.run(None, {"sample": batch.astype(self.f_dtype), "timestep": t_arr,
                                       "encoder_hidden_states": emb})[0].astype(np.float64)
            if cfg:
                out = out[0:1] + guidance * (out[1:2] - out[0:1])
            x0 = (out * (-s / (s ** 2 + 1) ** 0.5) + x / (s ** 2 + 1)) if v_pred else (x - s * out)
            if s_next == 0:
                x = x0
            elif steps > 1:  # Euler ancestral: deterministic part to sigma_down, then fresh noise of sigma_up
                up = (s_next ** 2 * (s ** 2 - s_next ** 2) / s ** 2) ** 0.5
                down = (s_next ** 2 - up ** 2) ** 0.5
                x = x + (x - x0) / s * (down - s) + rng.standard_normal(x.shape) * up
            on_step(i + 1, len(ts))
        img = self.vae.run(None, {"latent_sample": (x / self.scaling).astype(self.f_dtype)})[0][0].astype(np.float32)
        return np.clip((img.transpose(1, 2, 0) + 1) * 127.5, 0, 255).round().astype(np.uint8)


def save_png(pixels: np.ndarray, path: str, metadata: dict) -> None:
    from PIL import Image
    from PIL.PngImagePlugin import PngInfo

    info = PngInfo()
    info.add_text("parameters", json.dumps(metadata))
    info.add_text("Software", "Orqis")
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    tmp = path + ".part"
    Image.fromarray(pixels).save(tmp, format="PNG", pnginfo=info)
    os.replace(tmp, path)


# ---- main loop ------------------------------------------------------------------------------------
def main() -> None:
    pipe: Pipeline | None = None
    emit(id=None, event="ready", pid=os.getpid())
    for line in sys.stdin:
        if not line.strip():
            continue
        msg = json.loads(line)
        rid, cmd = msg.get("id"), msg.get("cmd")
        try:
            if cmd == "ping":
                emit(id=rid, event="pong", loaded=pipe.folder if pipe else None)
            elif cmd == "release":
                pipe = None
                gc.collect()
                emit(id=rid, event="released")
            elif cmd == "quit":
                emit(id=rid, event="bye")
                return
            elif cmd == "generate":
                load_s = 0.0
                if pipe is None or pipe.folder != msg["model_dir"]:
                    pipe = None
                    gc.collect()
                    emit(id=rid, event="loading")
                    t = time.perf_counter()
                    pipe = Pipeline(msg["model_dir"])
                    load_s = time.perf_counter() - t
                t = time.perf_counter()
                pixels = pipe.generate(msg["prompt"], msg.get("negative_prompt") or "", int(msg["width"]), int(msg["height"]),
                                       int(msg["steps"]), float(msg.get("guidance") or 0.0), int(msg["seed"]),
                                       lambda i, n, rid=rid: emit(id=rid, event="progress", step=i, steps=n))
                gen_s = time.perf_counter() - t
                save_png(pixels, msg["out"], msg.get("metadata") or {})
                emit(id=rid, event="done", path=msg["out"], load_s=round(load_s, 2), generate_s=round(gen_s, 2),
                     device=pipe.device)
            else:
                emit(id=rid, event="error", message=f"Unknown command {cmd!r}")
        except Exception as e:  # noqa: BLE001 - reported to the engine
            emit(id=rid, event="error", message=f"{type(e).__name__}: {e}", trace=traceback.format_exc()[-2000:])


if __name__ == "__main__":
    main()
