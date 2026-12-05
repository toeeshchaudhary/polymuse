"""Polymuse sample: a small machine-learning lab, hosted by Graftcode Gateway.

A two-layer neural network written in numpy and trained with gradient descent, plus the
plots a notebook would draw: interactive Plotly figures (scatter, training curves,
confusion-matrix heatmap, ROC), a static matplotlib image (decision boundary), and
labelled rows that Polymuse charts and tables on its own.

Wire convention: collections cross MCP as JSON text, so datasets and trained models are
passed around as JSON strings (declared `str`). Every call is pure and takes about a
second, so each step shows on the canvas with its result.
"""

import base64
import io
import json

import numpy as np


def _load(value: str | dict) -> dict:
    data = json.loads(value) if isinstance(value, str) else value
    if not isinstance(data, dict):
        raise ValueError("expected a JSON object")
    return data


def _xy(dataset: str | dict) -> tuple[np.ndarray, np.ndarray]:
    d = _load(dataset)
    if "X" not in d or "y" not in d:
        raise ValueError("dataset must come from make_dataset (it needs X and y)")
    return np.asarray(d["X"], dtype=float), np.asarray(d["y"], dtype=int)


def _fig(data: list, layout: dict) -> str:
    """A Plotly figure as JSON ({data, layout}); Polymuse draws and themes it."""
    import plotly.graph_objects as go

    return go.Figure(data=data, layout=layout).to_json()


def _sigmoid(z: np.ndarray) -> np.ndarray:
    return 1.0 / (1.0 + np.exp(-np.clip(z, -30, 30)))


def _forward(params: dict, X: np.ndarray) -> np.ndarray:
    h = np.tanh(X @ params["W1"] + params["b1"])
    return _sigmoid(h @ params["W2"] + params["b2"]).ravel()


def _params(training: str | dict) -> tuple[dict, dict]:
    t = _load(training)
    m = t.get("model")
    if not m:
        raise ValueError("training must come from train")
    params = {k: np.asarray(m[k], dtype=float) for k in ("W1", "b1", "W2", "b2")}
    return t, params


def _scale(t: dict, X: np.ndarray) -> np.ndarray:
    return (X - np.asarray(t["model"]["mean"])) / np.asarray(t["model"]["std"])


class MlLab:
    @staticmethod
    def make_dataset(kind: str, samples: int, noise: float, seed: int) -> str:
        """Two-class 2-D dataset: kind is "moons", "circles", "blobs" or "spiral". Returns {kind, X, y}."""
        from sklearn.datasets import make_blobs, make_circles, make_moons

        n = max(40, min(int(samples), 5000))
        rng = np.random.default_rng(int(seed))
        k = (kind or "moons").strip().lower()
        if k == "moons":
            X, y = make_moons(n, noise=float(noise), random_state=int(seed))
        elif k == "circles":
            X, y = make_circles(n, noise=float(noise), factor=0.5, random_state=int(seed))
        elif k == "blobs":
            X, y = make_blobs(n, centers=2, cluster_std=1.0 + 4 * float(noise), random_state=int(seed))
        elif k == "spiral":
            t = np.sqrt(rng.random(n // 2)) * 3 * np.pi
            a = np.c_[t * np.cos(t), t * np.sin(t)] / 3
            X = np.r_[a, -a] + rng.normal(0, float(noise), (2 * (n // 2), 2))
            y = np.r_[np.zeros(n // 2, dtype=int), np.ones(n // 2, dtype=int)]
        else:
            raise ValueError('kind must be "moons", "circles", "blobs" or "spiral"')
        return json.dumps({"kind": k, "X": np.round(X, 4).tolist(), "y": y.astype(int).tolist()})

    @staticmethod
    def dataset_plot(dataset: str) -> str:
        """Interactive scatter of the dataset, coloured by class (Plotly figure JSON)."""
        import plotly.graph_objects as go

        X, y = _xy(dataset)
        traces = [go.Scatter(x=X[y == c, 0], y=X[y == c, 1], mode="markers", name=f"class {c}", marker={"size": 6, "opacity": 0.8}) for c in (0, 1)]
        return _fig(traces, {"title": f"{_load(dataset).get('kind', 'dataset')} ({len(y)} points)", "xaxis": {"title": "x₁"}, "yaxis": {"title": "x₂"}})

    @staticmethod
    def train(dataset: str, hidden: int, epochs: int, learning_rate: float, seed: int) -> str:
        """Train a 2-layer tanh network with full-batch gradient descent on 75% of the data.

        Returns {metrics, history, confusion, roc, model}: everything the plot functions need.
        """
        from sklearn.metrics import confusion_matrix, f1_score, precision_score, recall_score, roc_auc_score, roc_curve
        from sklearn.model_selection import train_test_split

        X, y = _xy(dataset)
        Xtr, Xte, ytr, yte = train_test_split(X, y, test_size=0.25, random_state=int(seed), stratify=y)
        mean, std = Xtr.mean(0), Xtr.std(0) + 1e-9
        Xtr_s, Xte_s = (Xtr - mean) / std, (Xte - mean) / std

        rng = np.random.default_rng(int(seed))
        h = max(2, min(int(hidden), 256))
        p = {
            "W1": rng.normal(0, 1 / np.sqrt(2), (2, h)),
            "b1": np.zeros(h),
            "W2": rng.normal(0, 1 / np.sqrt(h), (h, 1)),
            "b2": np.zeros(1),
        }
        lr = float(learning_rate)
        n_epochs = max(1, min(int(epochs), 5000))
        every = max(1, n_epochs // 100)
        history = []
        for epoch in range(1, n_epochs + 1):
            a1 = np.tanh(Xtr_s @ p["W1"] + p["b1"])
            out = _sigmoid(a1 @ p["W2"] + p["b2"]).ravel()
            eps = 1e-9
            loss = float(-np.mean(ytr * np.log(out + eps) + (1 - ytr) * np.log(1 - out + eps)))
            d2 = (out - ytr)[:, None] / len(ytr)
            gW2, gb2 = a1.T @ d2, d2.sum(0)
            d1 = (d2 @ p["W2"].T) * (1 - a1**2)
            gW1, gb1 = Xtr_s.T @ d1, d1.sum(0)
            for k, g in (("W1", gW1), ("b1", gb1), ("W2", gW2), ("b2", gb2)):
                p[k] -= lr * g
            if epoch % every == 0 or epoch == 1 or epoch == n_epochs:
                history.append(
                    {
                        "epoch": epoch,
                        "loss": round(loss, 5),
                        "train_accuracy": round(float(np.mean((out > 0.5) == ytr)), 4),
                        "test_accuracy": round(float(np.mean((_forward(p, Xte_s) > 0.5) == yte)), 4),
                    }
                )

        prob = _forward(p, Xte_s)
        pred = (prob > 0.5).astype(int)
        fpr, tpr, _ = roc_curve(yte, prob)
        metrics = {
            "accuracy": round(float(np.mean(pred == yte)), 4),
            "precision": round(float(precision_score(yte, pred, zero_division=0)), 4),
            "recall": round(float(recall_score(yte, pred, zero_division=0)), 4),
            "f1": round(float(f1_score(yte, pred, zero_division=0)), 4),
            "auc": round(float(roc_auc_score(yte, prob)), 4),
            "final_loss": history[-1]["loss"],
            "train_size": int(len(ytr)),
            "test_size": int(len(yte)),
        }
        return json.dumps(
            {
                "kind": _load(dataset).get("kind"),
                "settings": {"hidden": h, "epochs": n_epochs, "learning_rate": lr, "seed": int(seed)},
                "metrics": metrics,
                "history": history,
                "confusion": confusion_matrix(yte, pred, labels=[0, 1]).tolist(),
                "roc": {"fpr": np.round(fpr, 4).tolist(), "tpr": np.round(tpr, 4).tolist()},
                "model": {k: np.round(v, 6).tolist() for k, v in p.items()} | {"mean": mean.tolist(), "std": std.tolist()},
            }
        )

    @staticmethod
    def metrics(training: str) -> str:
        """Test-set metrics as one object (accuracy, precision, recall, f1, auc, final_loss, sizes)."""
        return json.dumps(_load(training)["metrics"])

    @staticmethod
    def metric_rows(training: str) -> str:
        """Scores as labelled rows [{metric, value}]: Polymuse draws them as a bar chart or a table."""
        m = _load(training)["metrics"]
        return json.dumps([{"metric": k, "value": m[k]} for k in ("accuracy", "precision", "recall", "f1", "auc")])

    @staticmethod
    def history_rows(training: str) -> str:
        """The training history as rows [{epoch, loss, train_accuracy, test_accuracy}] (a native line chart)."""
        return json.dumps(_load(training)["history"])

    @staticmethod
    def training_curves(training: str) -> str:
        """Loss and accuracy per epoch on two axes (Plotly figure JSON)."""
        import plotly.graph_objects as go

        hist = _load(training)["history"]
        ep = [r["epoch"] for r in hist]
        data = [
            go.Scatter(x=ep, y=[r["loss"] for r in hist], name="loss", mode="lines"),
            go.Scatter(x=ep, y=[r["train_accuracy"] for r in hist], name="train accuracy", mode="lines", yaxis="y2"),
            go.Scatter(x=ep, y=[r["test_accuracy"] for r in hist], name="test accuracy", mode="lines", yaxis="y2", line={"dash": "dot"}),
        ]
        return _fig(
            data,
            {
                "title": "Training",
                "xaxis": {"title": "epoch"},
                "yaxis": {"title": "loss"},
                "yaxis2": {"title": {"text": "accuracy", "standoff": 8}, "overlaying": "y", "side": "right", "range": [0, 1.02], "automargin": True},
                "legend": {"orientation": "h", "y": -0.25},
                "margin": {"r": 70},
            },
        )

    @staticmethod
    def confusion_heatmap(training: str) -> str:
        """Confusion matrix on the test set as an annotated heatmap (Plotly figure JSON)."""
        import plotly.graph_objects as go

        cm = _load(training)["confusion"]
        labels = ["class 0", "class 1"]
        return _fig(
            [go.Heatmap(z=cm, x=labels, y=labels, text=cm, texttemplate="%{text}", colorscale="Blues", showscale=False)],
            {"title": "Confusion matrix (test set)", "xaxis": {"title": "predicted"}, "yaxis": {"title": "actual", "autorange": "reversed"}},
        )

    @staticmethod
    def roc_plot(training: str) -> str:
        """ROC curve with its AUC (Plotly figure JSON)."""
        import plotly.graph_objects as go

        t = _load(training)
        roc = t["roc"]
        return _fig(
            [
                go.Scatter(x=roc["fpr"], y=roc["tpr"], mode="lines", name=f"model (AUC {t['metrics']['auc']:.3f})", fill="tozeroy"),
                go.Scatter(x=[0, 1], y=[0, 1], mode="lines", name="chance", line={"dash": "dash"}),
            ],
            {"title": "ROC curve", "xaxis": {"title": "false positive rate"}, "yaxis": {"title": "true positive rate"}},
        )

    @staticmethod
    def decision_boundary(dataset: str, training: str) -> str:
        """What the network learned: its decision regions over the data, as a PNG image (matplotlib)."""
        import matplotlib

        matplotlib.use("Agg")
        import matplotlib.pyplot as plt

        X, y = _xy(dataset)
        t, p = _params(training)
        pad = 0.5
        xs = np.linspace(X[:, 0].min() - pad, X[:, 0].max() + pad, 220)
        ys = np.linspace(X[:, 1].min() - pad, X[:, 1].max() + pad, 220)
        gx, gy = np.meshgrid(xs, ys)
        prob = _forward(p, _scale(t, np.c_[gx.ravel(), gy.ravel()])).reshape(gx.shape)

        fig, ax = plt.subplots(figsize=(6, 4.2), dpi=120)
        ax.contourf(gx, gy, prob, levels=20, cmap="RdBu_r", alpha=0.75)
        ax.contour(gx, gy, prob, levels=[0.5], colors="k", linewidths=1.2)
        ax.scatter(X[:, 0], X[:, 1], c=y, cmap="RdBu_r", edgecolors="white", linewidths=0.4, s=16)
        ax.set_title(f"Decision boundary · accuracy {t['metrics']['accuracy']:.0%}")
        ax.set_xlabel("x₁")
        ax.set_ylabel("x₂")
        fig.tight_layout()
        buf = io.BytesIO()
        fig.savefig(buf, format="png")
        plt.close(fig)
        return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()

    @staticmethod
    def predict(training: str, x: float, y: float) -> str:
        """Classify one point with the trained network: {x, y, class, probability}."""
        t, p = _params(training)
        prob = float(_forward(p, _scale(t, np.array([[float(x), float(y)]])))[0])
        return json.dumps({"x": float(x), "y": float(y), "class": int(prob > 0.5), "probability": round(prob, 4)})

    @staticmethod
    def compare_models(dataset: str, seed: int) -> str:
        """Test accuracy of five classic scikit-learn models on the same split, as rows [{model, accuracy, fit_ms}]."""
        import time
        import warnings

        from sklearn.exceptions import ConvergenceWarning
        from sklearn.ensemble import RandomForestClassifier
        from sklearn.linear_model import LogisticRegression
        from sklearn.model_selection import train_test_split
        from sklearn.neighbors import KNeighborsClassifier
        from sklearn.neural_network import MLPClassifier
        from sklearn.pipeline import make_pipeline
        from sklearn.preprocessing import StandardScaler
        from sklearn.svm import SVC

        X, y = _xy(dataset)
        Xtr, Xte, ytr, yte = train_test_split(X, y, test_size=0.25, random_state=int(seed), stratify=y)
        models = {
            "Logistic regression": LogisticRegression(),
            "k-nearest neighbours": KNeighborsClassifier(7),
            "SVM (RBF)": SVC(),
            "Random forest": RandomForestClassifier(120, random_state=int(seed)),
            "MLP (scikit-learn)": MLPClassifier((32, 32), max_iter=800, random_state=int(seed)),
        }
        warnings.filterwarnings("ignore", category=ConvergenceWarning)
        rows = []
        for name, model in models.items():
            start = time.perf_counter()
            pipe = make_pipeline(StandardScaler(), model).fit(Xtr, ytr)
            rows.append({"model": name, "accuracy": round(float(pipe.score(Xte, yte)), 4), "fit_ms": round((time.perf_counter() - start) * 1000, 1)})
        return json.dumps(sorted(rows, key=lambda r: -r["accuracy"]))

    @staticmethod
    def summary(training: str) -> str:
        """One flat row describing a run (settings + scores), ready to store with an Insert row block."""
        t = _load(training)
        s, m = t["settings"], t["metrics"]
        return json.dumps(
            {
                "dataset": t.get("kind"),
                "hidden": s["hidden"],
                "epochs": s["epochs"],
                "learning_rate": s["learning_rate"],
                "accuracy": m["accuracy"],
                "auc": m["auc"],
                "final_loss": m["final_loss"],
            }
        )

    @staticmethod
    def report(dataset: str, training: str) -> str:
        """What a web page needs to show a run: {summary, metrics, history, image} (image is a PNG data URL)."""
        return json.dumps(
            {
                "summary": json.loads(MlLab.summary(training)),
                "metrics": _load(training)["metrics"],
                "history": [{"epoch": r["epoch"], "loss": r["loss"], "test_accuracy": r["test_accuracy"]} for r in _load(training)["history"]],
                "image": MlLab.decision_boundary(dataset, training),
            }
        )
