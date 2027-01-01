# FaceMap

A stand-alone face mapping and comparison tool. Drop in one photo to map a face to
478 landmarks, then drop in a second photo to see, node by node, which parts of the
two faces line up and which do not.

Static files only — no build step, no server-side code, no uploads. Open the folder
through any static file host (or the GitHub Pages copy of this repo at `/face-map/`)
and it runs entirely in the browser.

## How it works

1. **Map.** A face mesh model (`vendor/face_landmarker.task`, run by MediaPipe Tasks
   Vision in WebAssembly) finds one face and returns 478 landmarks: 468 mesh points
   around the jaw, brows, eyes, nose and lips, plus 10 iris points. The largest face
   in the photo is the one that gets mapped.
2. **Measure.** Landmarks are converted from image-relative coordinates into pixels,
   so every distance below is a real distance on that face. From there the page
   derives face width ÷ height, eye spacing, nose width, mouth width, jaw width and a
   mesh symmetry figure (each node reflected across the face's own midline, measured
   against its nearest counterpart).
3. **Align.** The second face is fitted onto the first with a similarity transform —
   translation, uniform scale and rotation, solved in 3D by Horn's quaternion method
   over the mesh's x, y and estimated depth. Fitting in 3D is what lets a turned head
   be compared with a front-on one; a 2D fit cannot undo yaw or pitch at all. Only
   shape survives the fit: size, camera distance and head angle are deliberately
   factored out.
4. **Compare.** Every node gets a drift figure: the distance between where it sits on
   face 1 and where the fitted face 2 put it, divided by the face's RMS radius. Drift
   under the tolerance is "lined up", up to twice the tolerance is "close", beyond
   that is "didn't line up". The headline score is the mean of per-node agreement.

The node map colours face 1 by those verdicts and draws the displacement to where
face 2's node landed. The tolerance slider re-classifies everything live without
re-running detection, and hovering the map reports a single node.

## What the score means

It is mesh agreement, not identity. Measured on the pairs used while building this:

| Pair | Mean drift | Score at 2% tolerance |
| --- | --- | --- |
| The same photo twice | 0.00% | 100% |
| The same photo, rotated 18° and shrunk to 70% | 1.46% | 64% |
| One person, two photos (head turned, different light) | 3.75% | 23% |
| Two different people, both front-on | 3.22% | 30% |

So a re-encoded copy of one photo already drifts, a turned head drifts more, and two
different people can land closer together than one person photographed twice. 468
landmarks rigidly fitted do not carry enough identity signal to answer "same person?".
What they do carry is *where* the two meshes disagree — which is the point of the node
map and the region table. Read those.

## Running it locally

Any static server works, as long as it serves `.wasm` with a WebAssembly-friendly
type and `.js` as JavaScript:

```sh
python3 -m http.server 3000
# then open http://localhost:3000/face-map/
```

Opening `index.html` straight from disk will not work: ES modules and the WASM
engine need to be fetched over HTTP.

## Vendored engine

`vendor/` holds a pinned copy of MediaPipe Tasks Vision 0.10.20 (`vision_bundle.js`,
`vision_wasm_internal.js`, `vision_wasm_internal.wasm`) and the float16 face landmarker
model, so the page needs no CDN at runtime. Both are Apache-2.0 licensed by Google —
see `vendor/vision/LICENSE`. To upgrade, copy the same files from a newer
`@mediapipe/tasks-vision` release and re-check the landmarker model.

`vision_bundle.js` is the package's ESM `vision_bundle.mjs`, renamed so that every
static host serves it with a JavaScript MIME type.

## Limits

This compares facial geometry, nothing else. It is not a biometric identification
system and must not be used as one: it does not prove two photos are the same person,
and a low score does not prove they are not. Pose, expression, lighting, makeup,
occlusion and image quality all move the nodes. It is a way to look at a face part by
part, and to see what changed between two pictures.

Your photos never leave the browser: each image is decoded, measured and discarded on
the page, and no file is uploaded anywhere. The engine itself is Google's MediaPipe,
whose notice (`vendor/vision/NOTICE`) states that the Tasks APIs report anonymous
performance and utilization metrics to Google.
