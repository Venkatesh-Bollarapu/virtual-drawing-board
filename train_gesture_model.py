"""Train a small PyTorch gesture classifier on the samples recorded with collect_gestures.py.

Run:  python train_gesture_model.py
Outputs (in models/ and results/):
  gesture_model.npz            weights used by  gesture_drawing_board.py --model models/gesture_model.npz
  gesture_loss_curve.png       training vs validation loss (watch for overfitting: val loss rising while train falls)
  gesture_confusion_matrix.png which gestures get confused with which
  gesture_metrics.json         accuracy, per-gesture precision/recall, and the rule-based baseline

How the data is handled
* Train/validation split is done per recording SESSION, not per frame (frames inside one recording are almost
  identical, so a random split would leak and give a fake-high accuracy).
* Augmentation (random small rotation, scale and jitter of the landmarks) is applied to the training data only.
* The weights from the epoch with the lowest validation loss are saved (simple early stopping).
"""
import argparse
import csv
import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import torch
from torch import nn

import gestures

ROOT = Path(__file__).resolve().parent


def load_csv(path):
    sessions, labels, feats = [], [], []
    with open(path, newline="") as f:
        for row in csv.DictReader(f):
            sessions.append(int(row["session"]))
            labels.append(row["label"])
            feats.append([float(row[f"f{i}"]) for i in range(42)])
    return np.array(sessions), np.array(labels), np.array(feats, dtype=np.float32)


def split_by_session(sessions, y, n_classes, val_frac, rng):
    """Hold out whole recording sessions for validation. Returns (train_mask, val_mask, leaky_classes)."""
    val = np.zeros(len(y), dtype=bool)
    leaky = []
    for c in range(n_classes):
        idx = np.where(y == c)[0]
        uniq = np.unique(sessions[idx])
        if len(uniq) >= 2:
            k = max(1, int(round(len(uniq) * val_frac)))
            chosen = rng.choice(uniq, size=k, replace=False)
            val[idx[np.isin(sessions[idx], chosen)]] = True
        else:  # only one session: fall back to a random frame split (optimistic!)
            leaky.append(c)
            perm = rng.permutation(idx)
            val[perm[: max(1, int(len(idx) * val_frac))]] = True
    return ~val, val, leaky


def augment(x, rng):
    pts = x.reshape(-1, 21, 2)
    theta = rng.uniform(-np.deg2rad(15), np.deg2rad(15), size=(len(x), 1))
    c, s = np.cos(theta), np.sin(theta)
    xr = c * pts[..., 0] - s * pts[..., 1]
    yr = s * pts[..., 0] + c * pts[..., 1]
    pts = np.stack([xr, yr], axis=-1) * rng.uniform(0.9, 1.1, size=(len(x), 1, 1))
    pts = pts + rng.normal(0, 0.02, size=pts.shape)
    return pts.reshape(len(x), 42).astype(np.float32)


def build_model(n_classes):
    return nn.Sequential(nn.Linear(42, 64), nn.ReLU(), nn.Dropout(0.1),
                         nn.Linear(64, 32), nn.ReLU(), nn.Linear(32, n_classes))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default=str(ROOT / "data" / "gestures.csv"))
    ap.add_argument("--epochs", type=int, default=80)
    ap.add_argument("--val-frac", type=float, default=0.2)
    ap.add_argument("--seed", type=int, default=0)
    args = ap.parse_args()

    rng = np.random.default_rng(args.seed)
    torch.manual_seed(args.seed)
    sessions, labels, X = load_csv(args.data)
    classes = [g for g in gestures.GESTURES if g in set(labels)]
    if len(classes) < 2:
        raise SystemExit("Need samples of at least 2 gestures. Run collect_gestures.py first.")
    y = np.array([classes.index(l) for l in labels])
    tr, va, leaky = split_by_session(sessions, y, len(classes), args.val_frac, rng)
    Xtr, ytr, Xva, yva = X[tr], y[tr], X[va], y[va]
    print(f"samples: train {len(ytr)}, validation {len(yva)}, gestures: {classes}")
    for c in leaky:
        print(f"WARNING: '{classes[c]}' has only 1 recording session -> its validation score is optimistic. "
              "Record more separate sessions.")

    model = build_model(len(classes))
    opt = torch.optim.Adam(model.parameters(), lr=1e-3)
    loss_fn = nn.CrossEntropyLoss()
    Xva_t, yva_t = torch.from_numpy(Xva), torch.from_numpy(yva)
    train_curve, val_curve, best, best_state = [], [], float("inf"), None

    for epoch in range(args.epochs):
        model.train()
        xa = torch.from_numpy(augment(Xtr, rng))
        yt = torch.from_numpy(ytr)
        perm = torch.randperm(len(yt))
        total = 0.0
        for i in range(0, len(yt), 64):
            b = perm[i:i + 64]
            opt.zero_grad()
            loss = loss_fn(model(xa[b]), yt[b])
            loss.backward()
            opt.step()
            total += loss.item() * len(b)
        model.eval()
        with torch.no_grad():
            vloss = loss_fn(model(Xva_t), yva_t).item()
        train_curve.append(total / len(yt))
        val_curve.append(vloss)
        if vloss < best:
            best = vloss
            best_state = {k: v.clone() for k, v in model.state_dict().items()}
        if epoch % 10 == 0 or epoch == args.epochs - 1:
            print(f"epoch {epoch:3d}  train loss {train_curve[-1]:.4f}  val loss {vloss:.4f}")

    model.load_state_dict(best_state)
    model.eval()
    with torch.no_grad():
        pred = model(Xva_t).argmax(1).numpy()
    acc = float((pred == yva).mean())
    rule_pred = np.array([(classes.index(p) if (p := gestures.rule_classify(x.reshape(21, 2))) in classes else -1)
                          for x in Xva])
    rule_acc = float((rule_pred == yva).mean())

    conf = np.zeros((len(classes), len(classes)), dtype=int)
    for t, p in zip(yva, pred):
        conf[t, p] += 1
    per_class = {}
    for i, c in enumerate(classes):
        tp = conf[i, i]
        per_class[c] = {"precision": float(tp / max(conf[:, i].sum(), 1)),
                        "recall": float(tp / max(conf[i].sum(), 1)),
                        "support": int(conf[i].sum())}

    (ROOT / "models").mkdir(exist_ok=True)
    (ROOT / "results").mkdir(exist_ok=True)
    layers = [m for m in model if isinstance(m, nn.Linear)]
    arrays = {}
    for i, lin in enumerate(layers):
        arrays[f"W{i}"] = lin.weight.detach().numpy().T.copy()
        arrays[f"b{i}"] = lin.bias.detach().numpy().copy()
    np.savez(ROOT / "models" / "gesture_model.npz", classes=np.array(classes), **arrays)

    plt.figure(figsize=(6, 4))
    plt.plot(train_curve, label="train loss (augmented)")
    plt.plot(val_curve, label="validation loss")
    plt.xlabel("epoch"); plt.ylabel("cross-entropy loss"); plt.legend(); plt.tight_layout()
    plt.savefig(ROOT / "results" / "gesture_loss_curve.png", dpi=150)
    plt.close()

    plt.figure(figsize=(5, 4.5))
    plt.imshow(conf, cmap="Blues")
    plt.xticks(range(len(classes)), classes, rotation=45); plt.yticks(range(len(classes)), classes)
    for i in range(len(classes)):
        for j in range(len(classes)):
            plt.text(j, i, conf[i, j], ha="center", va="center",
                     color="white" if conf[i, j] > conf.max() / 2 else "black")
    plt.xlabel("predicted"); plt.ylabel("true"); plt.tight_layout()
    plt.savefig(ROOT / "results" / "gesture_confusion_matrix.png", dpi=150)
    plt.close()

    metrics = {"classes": classes, "n_train": int(len(ytr)), "n_val": int(len(yva)),
               "val_accuracy_model": acc, "val_accuracy_rule_based": rule_acc,
               "best_val_loss": best, "per_class": per_class,
               "classes_with_single_session": [classes[c] for c in leaky]}
    (ROOT / "results" / "gesture_metrics.json").write_text(json.dumps(metrics, indent=2))
    print(f"\nvalidation accuracy  model: {acc:.1%}   rule-based baseline: {rule_acc:.1%}")
    print("saved models/gesture_model.npz and results/gesture_*")


if __name__ == "__main__":
    main()
