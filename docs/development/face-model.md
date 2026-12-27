# Face Landmarker

[Developer guide](README.md) · [Camera sampling benchmark](camera-benchmark.md)

The extension bundles Google's
unmodified [MediaPipe Face Landmarker model](https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task) (float16, version 1).
The extension loads it locally for calibration, testing in preview and focus tracking.

[Pose estimation](../../src/camera/tracking/pose.ts) reads the forward axis from the facial transformation matrix and pairs the eye blendshape scores from both eyes. Optional
calibration uses the median of three seconds of steady samples as a reference. The [tracking rules](../../src/camera/tracking/tracker.ts) apply these thresholds relative to that
reference.

## Calibration

The [calibration guide](../../src/camera/guide/guide.ts) starts with the center. Balanced and Strict measure nine points in total, including the four corners and the midpoint of each
edge. Separate prompts capture closed eyes, a downward glance toward the keyboard and a look above the screen. Each four-second measurement allows 1.6 seconds to move before
sampling. Relaxed can learn head positions for two more screens. The final checks use fresh samples and give you two seconds to move before counting matches. A check matching fewer
than 70% of samples shows a hint. Repeating it replaces only its score.

Reading a tab or sidebar can produce a strong sideways signal. The [screen edge checks](../../src/camera/tracking/edges.ts) compare each iris and the gaze scores with the measured
positions along the top, middle and bottom rows. They interpolate the horizontal limits between adjacent rows only where both were captured. The mean horizontal iris position,
measured in eye widths, helps distinguish a glance beyond the edge when the sideways score has stopped increasing. With a steady head, a close match to a measured lower corner can
also explain a stronger downward signal than the bottom-center dot. Older profiles keep their measured points.

## Tracking without a saved calibration

Without a saved calibration, the tracker uses the center of the frame and a neutral head angle of 0°. The position tolerance is a fraction of the frame width or height on either
side of the reference point.

Balanced and Strict can also estimate a temporary eye reference from at least six steady, centered readings spanning one second. They check for open eyes, visible irises and low
gaze scores before accepting the median. The reference stays fixed so a sustained glance cannot gradually become the new center. The tracker discards it when the face disappears,
the camera stops, a sampling gap exceeds 2.5 seconds, or the mode or calibration changes. Missing iris measurements fall back to the original rules. A saved calibration always
takes precedence.

With a temporary reference, a moderate sideways score accompanied by iris movement between 0.04 and 0.16 eye widths can count as reading the screen. For a level glance with a score
of at least 0.72, the tracker uses a shorter distance of 0.13 eye widths. Diagonal glances keep the wider margin to allow reading tabs near the corners. A sideways score of 0.80 or
higher still counts as looking away.

The temporary reference also helps with upward glances. When both irises rise, the lids open wider and the gaze stays near the horizontal center, the tracker can detect a look
above the screen even if the absolute upward score is low.

## Sensitivity thresholds

| Sensitivity | Sideways turn | Down | Up  | Position tolerance | Strong gaze score | Eye closure score | Sustained eye signal |
|-------------|---------------|------|-----|--------------------|-------------------|-------------------|----------------------|
| Relaxed     | 48°           | 36°  | 38° | ±24%               | 0.80              | 0.85              | 4 s                  |
| Balanced    | 26°           | 21°  | 26° | ±15%               | 0.40              | 0.67              | 600 ms               |
| Strict      | 21°           | 15°  | 19° | ±12%               | 0.29              | 0.57              | 400 ms               |

Both eyes must agree. Relaxed uses only strong eye signals so you can glance between monitors. Balanced and Strict also check each iris against the line between the corners of its
eye. The [vertical gaze rules](../../src/camera/tracking/vertical.ts) compare movement from center to the window edge with movement beyond the screen. Balanced normally switches
halfway between the edge and the off-screen reading, Strict at 40%. For a central glance toward the keyboard, the tracker can recognize a smaller movement when both irises and the
downward score independently pass 35% of their measured ranges in Balanced or 30% in Strict. Older calibrations and unfinished steps use the existing fallback rules.

A downward tilt can make the eyelids appear closed. With a saved reference, Balanced also recognizes a 15° downward tilt when the nose drops by at least 6% of the frame height. The
normal 21° threshold still applies when the nose stays level.

## Filtering and reminders

The eye filter uses up to three recent readings within 500 milliseconds to reject isolated changes in direction. A single weak reading can recover within 350 milliseconds.
With a temporary reference, a blink during an upward or sideways glance can obscure one more reading as the eyes reopen. The same gaze must resume within 500 milliseconds.
The gap adds no time toward confirming the glance, and the tracker waits for fresh evidence before sending a reminder. A missing face starts its own timer immediately.
See the [sampling benchmark](camera-benchmark.md) for the cost and response times of several detector schedules.

After a confirmed upward look, the tracker checks for a return relative to the top edge measured on that camera. On-screen readings need to agree for 350 milliseconds.
Borderline readings can last up to 1.1 seconds before the tracker treats them as a return. No reminder fires during that interval. A confirmed return resets the away timer.
Maximize the workspace on the screen you use when calibrating.

All sensitivity modes use the same reminder delays. By default, a visible distraction must last 10 continuous seconds and a missing face must last 30 continuous seconds. Switching
between them starts a fresh interval. The tracker sends one reminder until focus resumes. **Settings → Reminders** saves both delays in seconds locally in the Chrome profile.
Changing a delay applies it to the current interval without restarting the camera.

Lighting, glasses and camera placement can affect these estimates. Recalibrate after moving your webcam or adjusting your laptop lid.

The **Handwritten Notes** toggle defaults to off. When enabled, the tracker classifies downward looks as **Taking notes**. Other away alerts still apply.
Balanced and Relaxed can show **Taking notes** for up to 15 seconds after the last visible writing motion. The missing-face timer starts on the first missing frame in all modes.
A shorter user-selected delay ends the writing label when the reminder is due.

## Model license and checksum

The [model card](https://huggingface.co/litert-community/MediaPipe-FaceLandmarker) identifies its [Apache License 2.0](../../public/models/LICENSE.txt).
The [published file](https://huggingface.co/litert-community/MediaPipe-FaceLandmarker/blob/main/face_landmarker.task) has SHA-256
`64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff`.
