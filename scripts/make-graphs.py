# /// script
# requires-python = ">=3.12"
# dependencies = ["onnx==1.*", "gguf==0.*", "numpy==2.*"]
# ///
"""Makes the small graph files that run in the browser.

The weights are not in them. They stay in the files that LiquidAI and
onnx-community publish, which are downloaded apart:

  plain.onnx    LFM3, one token at a time
  verify.onnx   LFM3 that also checks guessed tokens and can undo them
  dspark.onnx   the DSpark drafter, which does the guessing
  dspark.json   how to lay out the drafter's GGUF file for dspark.onnx
  vocabulary.json   where to find the shared token table in LFM3's weights

Run it with: uv run scripts/make-graphs.py
"""

import json
from pathlib import Path

import numpy as np
import onnx
from gguf import GGUFReader
from onnx import TensorProto as T
from onnx import helper as h

ROOT = Path(__file__).parent.parent
MODELS = ROOT / "models"
OUT = ROOT / "graphs"
MS = "com.microsoft"

HIDDEN, HEADS, KV_HEADS, HEAD = 2048, 16, 4, 128
CONV_STATE = 6  # A convolution looks at 6 earlier tokens.
VOCAB = 128000
WORDS = [f"model_embed_tokens_weight_{part}" for part in ("quant", "scales", "zp")]


def share_vocabulary(graph):
    """Keep the table on the GPU once, even when both graphs use it.

    With constant weights, ONNX Runtime folds the head's Reshape into a
    separate 131 MB copy. With inputs, the reshape is just a view.
    """
    tensors = {t.name: t for t in graph.initializer}
    for name in WORDS:
        t = tensors[name]
        graph.input.append(h.make_tensor_value_info(name, t.data_type, t.dims))
        graph.initializer.remove(t)


def vocabulary_layout():
    target = {t.name: t for t in load_target().initializer}
    layout = []
    for name in WORDS:
        t = target[name]
        external = {item.key: item.value for item in t.external_data}
        assert external["location"] == "model_q4f16.onnx_data"
        rows, columns = t.dims
        layout.append(dict(name=name, dataType=T.DataType.Name(t.data_type).lower(),
                           rows=rows, columns=columns, offset=int(external["offset"]),
                           size=int(external["length"])))
    (OUT / "vocabulary.json").write_text(json.dumps(layout, indent=2) + "\n")


def save(graph, name):
    share_vocabulary(graph)
    model = h.make_model(
        graph,
        opset_imports=[h.make_opsetid("", 21), h.make_opsetid(MS, 1)],
        ir_version=10,
    )
    onnx.save(model, OUT / name)
    print(name, (OUT / name).stat().st_size // 1000, "KB")


GROUP = 320  # 128,000 words are 400 groups of 320.


def best_word(scores, name, rows):
    """The word with the highest score, as int32 [1, rows].

    ONNX Runtime looks for the highest of a row in one long loop on a single GPU
    thread, about 8 ms for 128,000 words. So this first finds the highest score of
    each small group, all at the same time, and then the highest of those. ArgMax
    would say where it is, but in 64-bit numbers, which WebGPU doesn't have: ONNX
    Runtime then goes on with them on the processor. So this marks where the
    highest score is, and takes the first marked place.
    """
    n = lambda part: f"{name}.{part}"
    ints = lambda part, *v: h.make_tensor(n(part), T.INT64, [len(v)], v)
    count = VOCAB // GROUP
    nodes = [
        h.make_node("Reshape", [scores, n("shape")], [n("groups")]),
        h.make_node("ReduceMax", [n("groups"), n("last")], [n("tops")], keepdims=1),
        h.make_node("ReduceMax", [n("tops"), n("middle")], [n("top")], keepdims=1),
        h.make_node("Equal", [n("groups"), n("top")], [n("here")]),
        h.make_node("Where", [n("here"), n("places"), n("none")], [n("found")]),
        h.make_node("ReduceMin", [n("found"), n("last")], [n("place")], keepdims=1),
        h.make_node("Add", [n("place"), n("starts")], [n("words")]),
        h.make_node("ReduceMin", [n("words"), n("middle")], [n("word")], keepdims=1),
        h.make_node("Reshape", [n("word"), n("flat")], [name]),
    ]
    constants = [
        ints("shape", rows, count, GROUP),
        ints("last", -1),
        ints("middle", 1),
        ints("flat", 1, -1),
        h.make_tensor(n("places"), T.INT32, [1, 1, GROUP], range(GROUP)),
        h.make_tensor(n("starts"), T.INT32, [1, count, 1], range(0, VOCAB, GROUP)),
        h.make_tensor(n("none"), T.INT32, [1], [10**9]),
    ]
    return nodes, constants


def load_target():
    model = onnx.load(MODELS / "model_q4f16.onnx", load_external_data=False)
    return model.graph


def simplify(graph):
    """One text at a time needs no padding, so everything about it goes."""
    renamed = {}
    seqlens = total = None
    for node in graph.node:
        if node.op_type == "Mul" and "/Mask_Mul_" in node.name:
            renamed[node.output[0]] = node.input[0]
        if node.op_type == "GroupQueryAttention":
            seqlens, total = node.input[5], node.input[6]
            node.input[10] = ""
            while node.input[-1] == "":
                node.input.pop()
    for node in graph.node:
        for i, name in enumerate(node.input):
            node.input[i] = renamed.get(name, name)
            if name == seqlens:
                node.input[i] = "last_position"
            if name == total:
                node.input[i] = "total_length"
    inputs = [v for v in graph.input if v.name != "attention_mask"]
    inputs += [
        h.make_tensor_value_info("last_position", T.INT32, [1]),
        h.make_tensor_value_info("total_length", T.INT32, [1]),
    ]
    del graph.input[:]
    graph.input.extend(inputs)


def prune(graph):
    """Removes what no output needs any more."""
    needed = {v.name for v in graph.output}
    kept = []
    for node in reversed(graph.node):
        if any(o in needed for o in node.output if o):
            needed.update(node.input)
            kept.append(node)
    del graph.node[:]
    graph.node.extend(reversed(kept))
    weights = [t for t in graph.initializer if t.name in needed]
    del graph.initializer[:]
    graph.initializer.extend(weights)
    inputs = [v for v in graph.input if v.name in needed]
    del graph.input[:]
    graph.input.extend(inputs)
    del graph.value_info[:]


def answer_with_tokens(graph):
    """Returns the best token of each position instead of 128,000 scores."""
    outputs = [v for v in graph.output if v.name != "logits"]
    nodes, constants = best_word("logits", "next", -1)
    graph.node.extend(nodes)
    graph.initializer.extend(constants)
    del graph.output[:]
    graph.output.append(h.make_tensor_value_info("next", T.INT32, [1, "kept"]))
    graph.output.extend(outputs)


def make_plain():
    graph = load_target()
    simplify(graph)
    answer_with_tokens(graph)
    prune(graph)
    save(graph, "plain.onnx")


def make_verify(taps):
    graph = load_target()
    simplify(graph)
    answer_with_tokens(graph)

    # Keep the whole history of each convolution's input for one step. The next
    # step then picks the 6 entries that end at the last accepted token.
    nodes = []
    for node in graph.node:
        if node.op_type != "CausalConvWithState":
            nodes.append(node)
            continue
        layer = node.input[3].split(".")[1]
        past, state, present = (f"{n}.{layer}" for n in ("past_conv", "conv_state", "present_conv"))
        nodes.append(h.make_node("Slice", [past, "conv_from", "conv_to", "axis_1"], [state]))
        nodes.append(h.make_node("Concat", [state, node.input[0]], [present], axis=1))
        node.input[3], node.output[1] = state, f"unused_{present}"
        nodes.append(node)
    del graph.node[:]
    graph.node.extend(nodes)
    for v in [*graph.input, *graph.output]:
        if "_conv." in v.name:
            v.type.tensor_type.shape.dim[1].dim_param = v.name.split("_")[0] + "_history"
    graph.initializer.append(h.make_tensor("axis_1", T.INT64, [1], [1]))
    graph.input.extend(
        [
            h.make_tensor_value_info("conv_from", T.INT64, [1]),
            h.make_tensor_value_info("conv_to", T.INT64, [1]),
        ]
    )

    # The drafter reads what five of the layers think of each token. A layer's
    # result is the sum that the next layer's first norm calculates.
    sums = [f"/model/layers.{i}/operator_layernorm/output_3" for i in taps]
    made = {o for n in graph.node for o in n.output}
    assert all(s in made for s in sums), "The graph has other names now"
    graph.node.append(h.make_node("Concat", sums, ["features"], axis=-1))
    graph.output.append(
        h.make_tensor_value_info(
            "features", T.FLOAT16, [1, "sequence_length", HIDDEN * len(taps)]
        )
    )
    prune(graph)
    save(graph, "verify.onnx")


class Weights:
    """Describes a file for ONNX made in the browser from a GGUF file."""

    def __init__(self, gguf):
        self.tensors = {t.name: t for t in GGUFReader(gguf).tensors}
        self.parts, self.size, self.initializers = [], 0, []

    def _add(self, name, dtype, dims, kind, source, length):
        entry = h.make_tensor(name, dtype, [0], [])
        entry.ClearField("dims")
        entry.dims.extend(dims)
        entry.ClearField("raw_data")
        entry.data_location = T.EXTERNAL
        for key, value in (
            ("location", "drafter.bin"),
            ("offset", self.size),
            ("length", length),
        ):
            entry.external_data.add(key=key, value=str(value))
        self.initializers.append(entry)
        part = {"kind": kind, "to": self.size, "length": length}
        if source is not None:
            t = self.tensors[source]
            part |= {"from": int(t.data_offset), "bytes": int(t.n_bytes)}
        self.parts.append(part)
        self.size += -(-length // 64) * 64
        return name

    def q4(self, source, flat=False):
        """A Q4_0 matrix: 32 numbers share a scale, exactly as ONNX has it."""
        t = self.tensors[source]
        assert t.tensor_type.name == "Q4_0", (source, t.tensor_type.name)
        width, rows = int(t.shape[0]), int(t.shape[1])
        blocks = width // 32
        shape = [rows, blocks * 16] if flat else [rows, blocks, 16]
        codes = self._add(
            f"{source}.codes", T.UINT8, shape, "q4", source, rows * blocks * 16
        )
        scales = self._add(
            f"{source}.scales",
            T.FLOAT16,
            [rows, blocks],
            "scales",
            source,
            rows * blocks * 2,
        )
        # Two ONNX tensors, filled in one pass over the same GGUF blocks.
        scale_part = self.parts.pop()
        self.parts[-1]["scales"] = scale_part["to"]
        return codes, scales, width, rows

    def half(self, source, dims=None):
        t = self.tensors[source]
        kind = {"F32": "f32", "BF16": "bf16"}[t.tensor_type.name]
        count = int(np.prod(t.shape))
        return self._add(source, T.FLOAT16, dims or [count], kind, source, count * 2)

    def eights(self, name, dims):
        """The zero point of 4-bit numbers, for an operation that needs it."""
        return self._add(name, T.UINT8, dims, "eights", None, int(np.prod(dims)))


class Graph:
    def __init__(self, weights):
        self.nodes, self.w, self.count, self.constants = [], weights, 0, {}

    def op(self, kind, inputs, outputs=1, domain="", **attributes):
        self.count += 1
        names = [f"{kind}_{self.count}_{i}" for i in range(outputs)]
        self.nodes.append(
            h.make_node(
                kind, inputs, names, name=names[0], domain=domain, **attributes
            )
        )
        return names[0] if outputs == 1 else names

    def ints(self, *values):
        name = "ints_" + "_".join(map(str, values))
        self.constants[name] = h.make_tensor(name, T.INT64, [len(values)], values)
        return name

    def matmul(self, x, source):
        codes, scales, width, rows = self.w.q4(source)
        return self.op(
            "MatMulNBits",
            [x, codes, scales],
            domain=MS,
            K=width,
            N=rows,
            bits=4,
            block_size=32,
            accuracy_level=4,
        )

    def norm(self, x, weight):
        return self.op(
            "SimplifiedLayerNormalization", [x, weight], axis=-1, epsilon=1e-5, stash_type=1
        )

    def reshape(self, x, *shape):
        return self.op("Reshape", [x, self.ints(*shape)])

    def rename(self, name, new):
        for node in self.nodes:
            node.output[:] = [new if o == name else o for o in node.output]
            node.input[:] = [new if i == name else i for i in node.input]


ROPE_POSITIONS = 4352  # There is room for 4,096 tokens, and it guesses ahead.
SHORTLIST = 32


def make_dspark():
    w = Weights(MODELS / "dspark-q4_0.gguf")
    g = Graph(w)
    block = "draft_length"
    layers = 5

    # The target's own table of words, shared with it.
    target = {t.name: t for t in load_target().initializer}
    words = [target[name] for name in WORDS]
    head_shape = target["model_embed_tokens_weight_quant_matmul_shape"]
    cos = w._add("cos", T.FLOAT16, [ROPE_POSITIONS, HEAD // 2], "cos", None, ROPE_POSITIONS * HEAD)
    sin = w._add("sin", T.FLOAT16, [ROPE_POSITIONS, HEAD // 2], "sin", None, ROPE_POSITIONS * HEAD)

    def rotate(x, positions):
        return g.op("RotaryEmbedding", [x, positions, cos, sin], domain=MS, interleaved=0)

    def heads(x, count):
        x = g.reshape(x, 1, -1, count, HEAD)
        return x

    def key_value(x, layer, positions):
        p = f"blk.{layer}."
        k = g.op("MatMulNBits", [x, *kv[layer][0][:2]], domain=MS, K=HIDDEN, N=KV_HEADS * HEAD, bits=4, block_size=32, accuracy_level=4)
        v = g.op("MatMulNBits", [x, *kv[layer][1][:2]], domain=MS, K=HIDDEN, N=KV_HEADS * HEAD, bits=4, block_size=32, accuracy_level=4)
        k = g.norm(heads(k, KV_HEADS), k_norm[layer])
        k = g.op("Transpose", [k], perm=[0, 2, 1, 3])
        v = g.op("Transpose", [heads(v, KV_HEADS)], perm=[0, 2, 1, 3])
        return rotate(k, positions), v

    kv = [(w.q4(f"blk.{i}.attn_k.weight"), w.q4(f"blk.{i}.attn_v.weight")) for i in range(layers)]
    k_norm = [w.half(f"blk.{i}.attn_k_norm.weight") for i in range(layers)]

    # What the target thought of the tokens accepted since the last draft.
    features = g.op("Slice", ["features", g.ints(0), "accepted", g.ints(1)])
    context = g.norm(g.matmul(features, "fc.weight"), w.half("enc.output_norm.weight"))

    x = g.op(
        "GatherBlockQuantized",
        [words[0].name, "block", words[1].name, words[2].name],
        domain=MS,
        bits=4,
        block_size=32,
        gather_axis=0,
        quantize_axis=1,
    )
    for i in range(layers):
        p = f"blk.{i}."
        ck, cv = key_value(context, i, "context_positions")
        g.nodes.append(h.make_node("Concat", [f"past.{i}.key", ck], [f"present.{i}.key"], axis=2))
        g.nodes.append(h.make_node("Concat", [f"past.{i}.value", cv], [f"present.{i}.value"], axis=2))

        y = g.norm(x, w.half(p + "attn_norm.weight"))
        bk, bv = key_value(y, i, "block_positions")
        keys = g.op("Concat", [f"present.{i}.key", bk], axis=2)
        values = g.op("Concat", [f"present.{i}.value", bv], axis=2)
        q = g.norm(heads(g.matmul(y, p + "attn_q.weight"), HEADS), w.half(p + "attn_q_norm.weight"))
        q = rotate(g.op("Transpose", [q], perm=[0, 2, 1, 3]), "block_positions")
        # Four heads share a key, so they go through as one longer query.
        q = g.reshape(q, 1, KV_HEADS, -1, HEAD)
        scale = "attention_scale"
        scores = g.op("MatMul", [g.op("Mul", [q, scale]), g.op("Transpose", [keys], perm=[0, 1, 3, 2])])
        y = g.op("MatMul", [g.op("Softmax", [scores], axis=-1), values])
        y = g.op("Transpose", [g.reshape(y, 1, HEADS, -1, HEAD)], perm=[0, 2, 1, 3])
        x = g.op("Add", [x, g.matmul(g.reshape(y, 1, -1, HIDDEN), p + "attn_output.weight")])

        y = g.norm(x, w.half(p + "ffn_norm.weight"))
        gate = g.matmul(y, p + "ffn_gate.weight")
        gate = g.op("Mul", [gate, g.op("Sigmoid", [gate])])
        y = g.op("Mul", [gate, g.matmul(y, p + "ffn_up.weight")])
        x = g.op("Add", [x, g.matmul(y, p + "ffn_down.weight")])
    x = g.norm(x, w.half("output_norm.weight"))

    head = g.op("Reshape", [words[0].name, head_shape.name])
    base = g.op(
        "MatMulNBits",
        [x, head, words[1].name, words[2].name],
        domain=MS,
        K=HIDDEN,
        N=VOCAB,
        bits=4,
        block_size=32,
        accuracy_level=4,
    )

    # Each guess also depends on the one before it. DSpark scores all 128,000
    # words again for every guess, one guess after another. Here the best 32
    # words of each position go through, against the best 32 before them, all at
    # once. guesses.js then picks the chain. Words are grouped by their number
    # modulo 400, which keeps the common ones, all with low numbers, apart.
    groups = g.reshape(base, -1, GROUP, VOCAB // GROUP)
    tops = g.op("ReduceMax", [groups, g.ints(1)], keepdims=1)
    here = g.op("Where", [g.op("Equal", [groups, tops]), "group_places", "no_place"])
    winners = g.op("ReduceMin", [here, g.ints(1)], keepdims=0)
    tops = g.reshape(tops, -1, VOCAB // GROUP)
    # The best 32 groups. The place of each goes along inside its score, as the
    # last 9 bits, for TopK itself gives places as 64-bit numbers.
    ranked = g.op("Mul", [g.op("Cast", [tops], to=T.FLOAT), "rank_steps"])
    ranked = g.op("Mul", [g.op("Floor", [ranked]), "rank_room"])
    ranked = g.op("Add", [ranked, "rank_places"])
    ranked, _ = g.op("TopK", [ranked, g.ints(SHORTLIST)], outputs=2, axis=-1)
    whole = g.op("Floor", [g.op("Div", [ranked, "rank_room"])])
    places = g.op("Sub", [ranked, g.op("Mul", [whole, "rank_room"])])
    at = g.op("Cast", [places], to=T.INT32)
    scores = g.op("GatherElements", [tops, at], axis=-1)
    rows = g.op("GatherElements", [winners, at], axis=-1)
    words_float = g.op("Add", [g.op("Mul", [rows, "group_count"]), places])
    words_found = g.op("Cast", [words_float], to=T.INT32)

    m1, s1, _, _ = w.q4("markov_w1.weight", flat=True)
    z1 = w.eights("markov_w1.zero", [VOCAB, 4])
    m2, s2, _, _ = w.q4("markov_w2.weight", flat=True)
    lookup = dict(domain=MS, bits=4, block_size=32, gather_axis=0, quantize_axis=1)
    first = g.op("Slice", ["block", g.ints(0), g.ints(1), g.ints(1)])
    first = g.op("Expand", [g.op("Cast", [first], to=T.FLOAT), g.ints(1, SHORTLIST)])
    # All but the last row, for any draft length.
    earlier = g.op("Slice", [words_float, g.ints(0), g.ints(-1), g.ints(0)])
    before = g.op("Concat", [first, earlier], axis=0)
    before = g.op("Cast", [before], to=T.INT32)
    links = g.op("GatherBlockQuantized", [m1, before, s1, z1], **lookup)
    pulls = g.op("GatherBlockQuantized", [m2, words_found, s2, z1], **lookup)
    push = g.op("MatMul", [links, g.op("Transpose", [pulls], perm=[0, 2, 1])])
    pairs = g.op("Add", [push, g.reshape(scores, -1, 1, SHORTLIST)])

    # How sure the drafter is of a guess, also given the word before it.
    confidence = w.half("conf_proj.weight", [HIDDEN + 256, 1])
    of_state, of_link = g.op(
        "Split", [confidence, g.ints(HIDDEN, 256)], outputs=2, axis=0
    )
    sure = g.op(
        "Add",
        [
            g.op("MatMul", [g.reshape(x, -1, 1, HIDDEN), of_state]),
            g.op("MatMul", [links, of_link]),
        ],
    )
    sure = g.op("Sigmoid", [g.op("Add", [sure, w.half("conf_proj.bias", [1])])])
    # All in one, to wait for the graphics chip only once.
    parts = [
        words_float,
        g.op("Cast", [g.reshape(sure, -1, SHORTLIST)], to=T.FLOAT),
        g.op("Cast", [g.reshape(pairs, -1, SHORTLIST * SHORTLIST)], to=T.FLOAT),
    ]
    g.nodes.append(h.make_node("Concat", parts, ["guesses"], axis=-1))

    info = h.make_tensor_value_info
    cache = lambda name, length: [
        info(f"{name}.{i}.{part}", T.FLOAT16, [1, KV_HEADS, length, HEAD])
        for i in range(layers)
        for part in ("key", "value")
    ]
    graph = h.make_graph(
        g.nodes,
        "dspark",
        [
            info("features", T.FLOAT16, [1, "checked", HIDDEN * 5]),
            info("accepted", T.INT64, [1]),
            info("context_positions", T.INT64, [1, "accepted_length"]),
            info("block", T.INT64, [1, block]),
            info("block_positions", T.INT64, [1, block]),
            *cache("past", "past_length"),
        ],
        [
            info("guesses", T.FLOAT, [block, SHORTLIST * (2 + SHORTLIST)]),
            *cache("present", "total_length"),
        ],
        [
            *w.initializers,
            *words,
            head_shape,
            *g.constants.values(),
            h.make_tensor("group_places", T.FLOAT, [1, GROUP, 1], range(GROUP)),
            h.make_tensor("no_place", T.FLOAT, [1], [GROUP]),
            h.make_tensor("rank_steps", T.FLOAT, [1], [128]),
            h.make_tensor("rank_room", T.FLOAT, [1], [512]),
            h.make_tensor("rank_places", T.FLOAT, [1, VOCAB // GROUP], range(VOCAB // GROUP)),
            h.make_tensor("group_count", T.FLOAT, [1], [VOCAB // GROUP]),
            h.make_tensor("attention_scale", T.FLOAT16, [], np.array([HEAD**-0.5], np.float16)),
        ],
    )
    save(graph, "dspark.onnx")
    (OUT / "dspark.json").write_text(
        json.dumps({"size": w.size, "ropePositions": ROPE_POSITIONS, "parts": w.parts}, separators=(",", ":"))
    )


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    vocabulary_layout()
    make_plain()
    make_verify([3, 7, 11, 19, 23])  # The results of layers 2, 6, 10, 18 and 22.
    make_dspark()
