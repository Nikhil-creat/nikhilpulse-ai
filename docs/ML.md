# Model card

## 1. Face landmarks
Google MediaPipe Face Landmarker (pretrained CNN), unmodified, running in the browser.

## 2. Temporal blink CNN (`backend/app/ai/models/blink_cnn.onnx`)
- Input: 16 eye-aspect-ratio values at about 10 fps, normalised by the window's 80th percentile.
- Network: Conv1d(8, k=5) → Conv1d(16, k=5) → Dense(24) → sigmoid. Trained with NumPy + Adam, exported to ONNX.
- **Training data is synthetic** (`ml/train_blink_cnn.py`).

| Synthetic holdout (4000 windows) | Value |
|---|---|
| Accuracy | 97.5% |
| Precision | 98.1% |
| Recall | 96.9% |
| Fixed threshold rule, same windows | 89.8% |

These numbers do **not** show real-world accuracy. The generator and test set share assumptions.
Next step: record labelled real sessions (with consent) and evaluate on them.

## 3. Strain forecast
Ridge regression per user, 15 minutes ahead, chronological 80/20 split. Always reported next to a
no-change baseline. Under 60 training pairs it says it is using a rule instead.

## 4. Strain index
A hand-written weighted heuristic. Not clinically validated.

## 5. Retrieval
BM25 plus `all-MiniLM-L6-v2` vectors in ChromaDB; lexical hash vectors if the model is unavailable.
