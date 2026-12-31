# Packaged base model artifact

`active_classifier.joblib` is the validated base TF-IDF + Logistic Regression artifact trained from the
synthetic v2 corpus using `backend/scripts/train_classifier.py`.

- Version: 1.0.0
- Training samples: 603 (594 corpus documents + 9 active framework metadata documents)
- Includes: criterion classifier, category classifier, out-of-domain relevance detector
- Framework signature: stored in `model_artifact_metadata.json`

## How the backend uses it

The backend looks for `active_classifier.joblib` in `EVIDENT_MODEL_DIR` (default `backend/data/models`).
It loads the artifact only when its stored framework criteria signature and criteria key match the active
framework. If the artifact is absent, corrupt, or built for different framework criteria, the backend safely
trains the same deterministic model in memory. No failure occurs.

To activate the packaged artifact, copy it into the configured model directory, for example:

```
mkdir -p data/models
cp model_artifacts/active_classifier.joblib data/models/active_classifier.joblib
```

or set `EVIDENT_MODEL_DIR=./model_artifacts` before starting the backend.
