# Face Landmarker

The extension bundles Google's unmodified [MediaPipe Face Landmarker model](https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task) (float16, version 1). The extension loads it locally for calibration, testing in preview and focus tracking.

[Pose estimation](../src/camera/pose.ts) reads the forward axis from the facial transformation matrix and pairs the eye blendshape scores from both eyes. Optional calibration uses the median of three seconds of steady samples as a reference. The [tracking rules](../src/camera/tracking.ts) apply these thresholds relative to that reference.

| Sensitivity | Sideways turn | Down | Up | Sustained eye signal |
| --- | --- | --- | --- | --- |
| Relaxed | 50° | 38° | 40° | Ignored |
| Balanced | 25° | 20° | 25° | 600 ms |
| Strict | 20° | 14° | 18° | 400 ms |

For weaker downward signals, the tracker also checks each iris against the line between the corners of its eye. Both eyes must agree. Calibration lets the tracker compare their positions to your usual gaze. Without calibration it uses a fixed threshold. A strong sideways look still takes priority when handwritten notes are enabled.

Lighting, glasses and camera placement can affect these estimates. If the detector loses the face entirely, the timer treats that as time away even with handwritten notes enabled.

The [model card](https://huggingface.co/litert-community/MediaPipe-FaceLandmarker) identifies its [Apache License 2.0](../public/models/LICENSE.txt). The [published file](https://huggingface.co/litert-community/MediaPipe-FaceLandmarker/blob/main/face_landmarker.task) has SHA-256 `64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff`.
