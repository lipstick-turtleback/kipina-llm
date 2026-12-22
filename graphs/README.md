# Graphs

These are **changed** files. `scripts/make-graphs.py` makes them from the graph of [onnx-community/LFM3-1.7B-ONNX](https://huggingface.co/onnx-community/LFM3-1.7B-ONNX) and the drafter [LiquidAI/LFM3-1.7B-DSpark-GGUF](https://huggingface.co/LiquidAI/LFM3-1.7B-DSpark-GGUF). They hold no weights; those come from Hugging Face.

| File              | What it is                                                           |
| ----------------- | -------------------------------------------------------------------- |
| `plain.onnx`      | LFM3 on its own                                                      |
| `verify.onnx`     | LFM3 that checks guesses, and can go back after a wrong one          |
| `dspark.onnx`     | The drafter, which guesses                                           |
| `vocabulary.json` | Offsets, types and shapes of the three buffers shared by both models |
| `dspark.json`     | Where each part of the drafter's weights goes                        |

[How the engine works](../docs/how-it-works.md) explains what was changed and why.

LFM3 and its drafter are by Liquid AI, Inc., under the [LFM Open License v1.0](../licences/lfm-open-license.txt), and so are these files.
