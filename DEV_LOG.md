# SignEase V2 Development Log

This document explains everything completed in this project so far. It is written like a step-by-step beginner tutorial.

## What SignEase V2 will become

SignEase V2 is a real-time sign language interpreter for desktop and mobile browsers.

The planned project features are:

- Webcam access
- Hand landmark detection with MediaPipe
- Alphabet recognition with TensorFlow.js
- Letter spelling and text-to-speech
- Mobile and desktop support
- Local sample image and landmark capture
- Optional AI sentence polishing

For the first stage, we set up the project and made the camera work.

---

# Part 1: Create the Next.js Project

## 1. Make sure Node.js and npm are installed

Open PowerShell or Command Prompt and run:

```powershell
node --version
npm --version
```

Node.js runs JavaScript outside the browser. npm installs JavaScript packages.

Our project used Node.js `v26.13.0` and npm `11.20.0`.

## 2. Move into the project folder

Our project folder is:

```text
D:\SignEase-V2
```

In PowerShell:

```powershell
Set-Location D:\SignEase-V2
```

## 3. Create the Next.js demo

We created a temporary lowercase project name because GitHub and npm package names should not contain capital letters:

```powershell
npx.cmd create-next-app@latest D:\signease-v2-temp --typescript --tailwind --eslint --app --src-dir --import-alias '@/*' --use-npm --yes
```

This created:

- A Next.js app
- App Router
- TypeScript
- Tailwind CSS
- ESLint
- The recommended `src` folder structure

## 4. Copy the template into the final project

After copying the files into `D:\SignEase-V2`, we installed dependencies:

```powershell
Set-Location D:\SignEase-V2
npm.cmd install
```

The `node_modules` folder contains downloaded packages. It is not normally committed to Git.

---

# Part 2: Install SignEase packages

MediaPipe detects hands and returns landmark points.

TensorFlow.js runs and trains the sign classification model in the browser.

Install both packages:

```powershell
npm.cmd install @mediapipe/tasks-vision @tensorflow/tfjs
```

We also installed a Next.js-compatible ESLint version:

```powershell
npm.cmd install --save-dev eslint@^9
```

---

# Part 3: Understand the important project folders

After setup, the project includes these folders:

```text
SignEase-V2/
├── dataset/
│   └── samples/          # Captured training samples will go here
├── public/
│   ├── models/           # MediaPipe model files
│   └── pretrained/       # TensorFlow.js trained model files
├── src/
│   ├── app/
│   │   ├── layout.tsx    # Shared page layout and metadata
│   │   ├── page.tsx      # Main page
│   │   └── globals.css   # Global styles
│   └── components/
│       └── CameraCanvas.tsx
├── package.json          # Project scripts and installed packages
└── DEV_LOG.md
```

## Beginner explanation

- `src/app/page.tsx` is the main page.
- `src/app/layout.tsx` controls common page structure.
- `src/app/globals.css` contains global styles.
- `src/components/` holds reusable UI components.
- `public/` contains files available directly through the website URL.
- `dataset/samples/` will store future training pictures and landmark data.

---

# Part 4: Customize the project name

We changed the package name in `package.json` from the temporary name to:

```json
"name": "signease-v2"
```

We changed the browser title and description in `src/app/layout.tsx`:

```typescript
export const metadata: Metadata = {
  title: "SignEase",
  description: "Real-time browser-based sign language interpreter",
};
```

We replaced the standard Next.js demo on `src/app/page.tsx` with a SignEase camera workspace.

---

# Part 5: Add the browser camera

The camera code is in:

```text
src/components/CameraCanvas.tsx
```

It is a client component because it uses browser features such as:

- `navigator.mediaDevices`
- `getUserMedia`
- HTML `<video>` elements
- Browser camera tracks

At the top of the file, we use:

```typescript
"use client";
```

This tells Next.js to run the component in the browser.

## How browser camera permission works

The camera does not start automatically.

The user first clicks **Enable Camera**. This is important because browsers should only ask for camera permission after a user action.

The button calls:

```typescript
navigator.mediaDevices.getUserMedia({
  video: {
    facingMode: { ideal: "user" },
    width: { ideal: 1280 },
    height: { ideal: 720 },
  },
  audio: false,
});
```

This means:

- `video` enables the camera.
- `audio: false` disables the microphone.
- `facingMode: "user"` prefers the front camera.
- `facingMode: "environment"` prefers the rear camera.
- `1280 x 720` is a preferred resolution, not a guaranteed one.

## What happens after permission is granted

The browser returns a `MediaStream`.

The stream is assigned to the video element:

```typescript
videoRef.current.srcObject = stream;
await videoRef.current.play();
```

The camera preview then appears on the page.

## Stop camera

The Stop Camera button stops each camera track:

```typescript
stream.getTracks().forEach((track) => track.stop());
```

Stopping tracks is important because it turns off the camera and releases it for other apps.

## Flip camera

The Flip Camera button changes the preferred camera:

```text
"user" -> "environment"
"environment" -> "user"
```

It stops the old stream and starts a new one with the selected camera.

## Camera cleanup

The component also stops the camera when the page is closed or unmounted:

```typescript
useEffect(() => {
  return () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
  };
}, []);
```

---

# Part 6: Camera permission troubleshooting

## Camera is unavailable

The app checks:

```typescript
navigator.mediaDevices?.getUserMedia
```

If it is missing, the app tells the user to use Chrome or Safari through:

- `http://localhost:3000`, or
- A secure `https://` website

Camera access generally does not work reliably on a normal HTTP network address.

## Permission denied

If the browser says camera permission was denied:

1. Click the camera or lock icon beside the website address.
2. Allow camera access.
3. Reload the page.
4. Click **Enable Camera** again.

## No camera found

Make sure:

- A webcam is connected.
- The webcam is not disabled in Windows settings.
- Your browser is allowed to use it.

## Camera in use

Close camera applications such as:

- Windows Camera
- Zoom
- Microsoft Teams
- OBS
- Another browser tab using the camera

Then try again.

---

# Part 7: Run the app

In PowerShell:

```powershell
Set-Location D:\SignEase-V2
npm.cmd run dev
```

Open:

```text
http://localhost:3000
```

Then:

1. Open the SignEase page.
2. Click **Enable Camera**.
3. Approve the browser camera permission.
4. Confirm that the live preview appears.
5. Click **Flip Camera** to switch cameras when available.
6. Click **Stop Camera** to turn the camera off.

---

# Part 8: Test the project

Linting checks code quality:

```powershell
npm.cmd run lint
```

A production build checks that Next.js can compile everything:

```powershell
npm.cmd run build
```

The SignEase camera implementation successfully passed:

- `npm run lint`
- `npm run build`
- A HTTP `200` page response on `localhost:3000`

---

# Part 9: Put the project on GitHub

Our GitHub repository is:

```text
https://github.com/HORRYZONE/SignEaseV2
```

## 1. Confirm GitHub login

```powershell
gh auth status
```

This showed that the `HORRYZONE` GitHub account was logged in.

## 2. Allow Git to use the Windows project folder

Because Windows does not record normal ownership information for this folder, Git needed a safe-directory setting:

```powershell
git config --global --add safe.directory D:/SignEase-V2
```

## 3. Initialize Git

```powershell
Set-Location D:\SignEase-V2
git init -b main
```

This initializes Git and creates the `main` branch.

## 4. Connect GitHub

```powershell
git remote add origin https://github.com/HORRYZONE/SignEaseV2.git
```

The remote name `origin` represents the GitHub repository.

## 5. Add all project files

```powershell
git add -A
```

This stages all files for the first commit.

## 6. Commit the initial project

```powershell
git commit -m "Initial SignEase V2 Next.js setup"
```

The initial commit was:

```text
2964c72
```

## 7. Push to GitHub

```powershell
git push -u origin main
```

The `-u` option remembers the link between local `main` and GitHub `main`.

---

# Part 10: Commit and publish the camera feature

After adding the camera implementation, we checked the changed files:

```powershell
git status --short
git diff --stat
```

We added the camera files:

```powershell
git add src/app/page.tsx src/components/CameraCanvas.tsx
```

We committed them:

```powershell
git commit -m "Add browser camera preview with permission handling"
```

We pushed the commit:

```powershell
git push
```

The camera commit was:

```text
ede0966
```

---

# Part 11: Daily Git workflow

Use this workflow after future changes:

## See what changed

```powershell
git status
```

## See detailed modifications

```powershell
git diff
```

## Stage changes

```powershell
git add -A
```

Or stage only specific files:

```powershell
git add src/app/page.tsx src/components/CameraCanvas.tsx
```

## Commit changes

```powershell
git commit -m "Describe what you changed"
```

## Push changes to GitHub

```powershell
git push
```

---

# Part 12: Common beginner commands

Start development:

```powershell
npm.cmd run dev
```

Stop the development server:

Press `Ctrl+C` in the terminal.

Check lint:

```powershell
npm.cmd run lint
```

Create a production build:

```powershell
npm.cmd run build
```

Install a package:

```powershell
npm.cmd install package-name
```

Install a development-only package:

```powershell
npm.cmd install --save-dev package-name
```

---

# Part 13: Current implementation status

Completed:

- Next.js App Router setup
- TypeScript setup
- Tailwind CSS setup
- ESLint setup
- MediaPipe package installed
- TensorFlow.js package installed
- SignEase project folders created
- Browser camera permission flow
- Live camera preview
- Stop camera control
- Flip camera control
- Camera error handling
- GitHub repository created
- Initial project pushed
- Camera feature pushed

Not implemented yet:

- MediaPipe hand landmark detection
- 21-point hand skeleton drawing
- Landmark coordinate normalization
- TensorFlow.js classifier
- Alphabet stabilization
- Multi-snap dataset capture
- Letter spelling
- Text-to-speech
- Optional AI sentence polishing

---

# Recommended next development step

MediaPipe hand landmark detection is now implemented. The next planned implementation step is to add sign normalization and the alphabetical classifier.

The implementation order from the software design document is:

1. Shared sign types
2. Landmark normalization
3. Letter stabilization
4. MediaPipe HandLandmarker
5. Sample storage
6. TensorFlow.js classifier
7. Camera skeleton display
8. Telemetry
9. Caption and speech controls
10. Multi-snap interface
11. Optional polish API and main workspace

---

# Part 14: Add live MediaPipe hand tracking

After the camera preview worked, we added MediaPipe HandLandmarker.

MediaPipe detects 21 points on each hand and also reports whether the detected hand is left or right.

## Download the hand model

We downloaded MediaPipe's official hand landmarker model into:

```text
public/models/hand_landmarker.task
```

The model file is the trained hand detector and landmark model.

## Copy the MediaPipe WASM runtime

MediaPipe also needs browser WebAssembly files.

We copied these files into:

```text
public/mediapipe/
```

The files include:

- `vision_wasm_internal.js`
- `vision_wasm_internal.wasm`
- `vision_wasm_module_internal.js`
- `vision_wasm_module_internal.wasm`

Keeping them in `public/` lets Next.js serve them from the local project instead of relying on a CDN.

## Initialize the tracker

The tracker setup is in:

```text
src/components/CameraCanvas.tsx
```

After camera permission is granted, the app loads the MediaPipe runtime:

```typescript
const vision = await FilesetResolver.forVisionTasks("/mediapipe");
```

It then creates a video-mode hand landmarker:

```typescript
const landmarker = await HandLandmarker.createFromOptions(vision, {
  baseOptions: {
    modelAssetPath: "/models/hand_landmarker.task",
    delegate: "GPU",
  },
  runningMode: "VIDEO",
  numHands: 2,
});
```

If GPU initialization fails, the app automatically retries with the CPU:

```typescript
delegate: "CPU"
```

This improves compatibility with older devices and browsers.

## Run detection every frame

The app uses `requestAnimationFrame` to process video frames.

```typescript
const result = landmarker.detectForVideo(video, performance.now());
```

The result includes:

- 21 normalized landmarks for each detected hand
- Left or right handedness
- A confidence score for handedness

## Draw the hand skeleton

The app draws MediaPipe's 21-point skeleton on an HTML canvas.

For each hand:

1. Draw a line for every entry in `HandLandmarker.HAND_CONNECTIONS`.
2. Draw a small point for every landmark.
3. Make the wrist a larger white point.
4. Show the detected hand label and confidence above the wrist.

The live debug display also shows:

- Hands detected
- Tracking FPS
- Tracker status
- Landmark count
- Handedness confidence

## Mirror handling

The front-facing camera is mirrored horizontally for a natural selfie view.

Because the camera is mirrored using CSS, the landmark coordinates are horizontally flipped before they are drawn:

```typescript
const mirroredX =
  facingMode === "user" ? 1 - landmark.x : landmark.x;
```

The rear camera is not mirrored.

## Test live tracking

1. Run `npm.cmd run dev`.
2. Open `http://localhost:3000`.
3. Click **Enable Camera**.
4. Approve camera permission.
5. Wait for **TRACKING LIVE**.
6. Put one hand in the camera view.
7. Confirm that 21 green landmark points and cyan or purple hand connections appear.
8. Add a second hand to test the two-hand limit.

The app should show detected hand labels and confidence values in the debug cards below the camera.

## Hand tracking troubleshooting

### The model never becomes ready

Check that these local URLs return successfully:

```text
http://localhost:3000/models/hand_landmarker.task
http://localhost:3000/mediapipe/vision_wasm_internal.wasm
```

Both should return `HTTP 200`.

### Tracking is slow

Try:

- Closing unused browser tabs
- Closing camera apps using the webcam
- Lowering system GPU load
- Using the CPU fallback automatically provided by the app

### No hand appears

Try:

- Better room lighting
- Keeping the whole hand in frame
- Moving the hand farther away if it is too large
- Keeping the palm and fingers visible

---

# Part 15: Create Dataset Sample Folders and Multi-Shot Captures

The next feature lets a developer collect labeled training data while the live hand tracker is visible.

## Where samples are stored

Samples are saved under:

```text
dataset/samples/<LABEL>/
```

For example, entering `A` creates:

```text
dataset/samples/A/
```

## Safe folder names

The browser and API allow:

- Letters
- Numbers
- Spaces
- Dots
- Underscores
- Hyphens

Spaces become underscores. The API blocks names such as `..` and path-traversal values.

## Create a folder

1. Enter text or a character in **Text or character**.
2. Click **Create / Open Folder**.
3. The local API creates the matching directory.
4. The active folder name appears above the controls.

The request is handled by:

```text
src/app/api/samples/save/route.ts
```

The route is local to the Next.js server and stores files directly on the development machine.

## Capture a burst

After the camera and tracker are active:

1. Choose a burst size: `10`, `25`, `50`, or `100`.
2. Choose an interval: `80`, `120`, `200`, or `500` milliseconds.
3. Click **Capture Multi-Shot**.
4. Hold the hand sign while the burst runs.

Each captured frame saves:

- A mirrored or raw `.jpg` camera image
- A JSON file containing the 126 normalized landmark values
- The capture label
- The capture index
- The capture timestamp

Images use names such as:

```text
A_1700000000000_0001.jpg
```

Landmark JSON uses the matching base name:

```text
A_1700000000000_0001.json
```

## The 126 landmark values

The data format is:

```text
0-62:   Left hand, 21 points x 3 coordinates
63-125: Right hand, 21 points x 3 coordinates
```

Each hand landmark is first:

1. Shifted so the wrist is `(0, 0, 0)`.
2. Divided by its maximum 3D distance.
3. Packed into three floats per landmark.

Undetected hand slots remain zero-filled.

## Frames without hands

The burst skips frames that do not contain at least one detected hand.
The progress count represents successfully saved sample files.

## Test the storage API

Create a test folder:

```powershell
$body = @{
  action = "create_folder"
  folderName = "TEST_A"
} | ConvertTo-Json

Invoke-RestMethod `
  -Uri "http://localhost:3000/api/samples/save" `
  -Method Post `
  -ContentType "application/json" `
  -Body $body
```

List existing sample counts:

```powershell
Invoke-RestMethod `
  -Uri "http://localhost:3000/api/samples/save" `
  -Method Get

---

# Part 16: Camera Selection, Hand Cropping, and Live Training

This stage improves the data collection and recognition workflow.

## Choose a specific camera

After the camera permission is granted, the app uses `enumerateDevices()` to list all video inputs.

The camera selector appears beside the camera controls. Selecting a camera stops the current stream and starts the selected `deviceId`.

Examples of devices are:

- Integrated webcam
- External USB webcam
- Rear phone camera
- Virtual camera

## Capture crops only the hand

Multi-shot capture now uses the 21 hand landmarks to calculate a minimum and maximum hand bounding box.

The crop:

1. Finds the minimum and maximum landmark X and Y coordinates.
2. Adds 24% padding around the hand.
3. Limits the crop to the video frame.
4. Resizes the crop to `256 x 256`.
5. Saves the crop as a JPEG.

This removes most background and makes the saved sample more consistent.

## One capture button

There is no separate create-folder button.

Clicking **Capture Multi-Shot** automatically:

1. Reads the text or character from the input.
2. Creates the folder if it does not exist.
3. Uses the existing folder if it already exists.
4. Starts the selected burst size and interval.
5. Saves only frames where a hand is detected.

For example, typing `A` again adds more samples to:

```text
dataset/samples/A/
```

instead of replacing it or creating a second folder.

## Train from saved samples

After collecting samples from at least two folders, click:

```text
Train & Enable Live Prediction
```

The app loads all saved `.json` landmark records through:

```text
/api/samples/save?dataset=true
```

It trains a TensorFlow.js MLP classifier with:

- `126` input values
- `128` ReLU neurons
- `20%` dropout
- `64` ReLU neurons
- One softmax output for each collected label

## Live prediction

After training, the camera analyzes the current 126 normalized landmark values approximately every 150 milliseconds.

The tracker HUD shows:

- Predicted label
- Confidence percentage
- FPS
- Detected hands
- Left/right handedness

For the best results:

- Capture at least 25 to 50 samples per label.
- Vary hand angle, distance, and tilt.
- Keep similar signs in separate folders.
- Use at least two different labels before training.

---

# Part 17: Stable Letter Output and Learned Motion Signs

The live prediction is now connected to a spelling output.

## Static letters need to stay consistent

For regular stationary handshapes:

1. The model must predict a single letter from `A` to `Z`.
2. Its confidence must be at least `85%`.
3. The same letter must stay above that confidence for 3 seconds.
4. The letter is added to the spelling output once.

If the prediction changes or confidence drops, the 3-second timer starts over.
Holding the same handshape does not repeatedly add the same letter. Move your
hand out of view or show another sign before trying to add that same letter
again.

Use the **Space**, **Backspace**, and **Clear** controls to edit the output.

## Capture a motion sign or phrase

Motion is learned from your data. There are no built-in J or Z trajectory rules.

1. Type a label such as `J`, `Z`, or `thank you`.
2. Select **Moving sign / phrase**.
3. Click **Record Motion Sequence** and perform the complete sign during the
   camera is recording.
4. Repeat the recording several times for the same label, then collect other
   labels.

Each recording lasts 3 seconds. The app samples normalized hand landmarks about
10 times per second. Each frame
contains the 126 wrist-centered hand values plus the left and right wrist
positions in the camera view. Those extra positions let the model learn signs
that move one or both hands through space, such as a hand moving away from the
face.

The complete sequence is saved as one labeled JSON sample. When you train:

- Static pose folders are learned from their static samples.
- A folder with motion recordings is learned from its motion sequences. Older
  static samples with the same label are not used for that motion class.
- Motion samples are aligned to the same 30-step, 3-second sequence used by the
  live camera.

Collect multiple examples of each motion label, varying speed and position.
For example, record `J` several times, then `Z` several times, and then the
other labels you want the model to distinguish. Train only after collecting at
least two labels.

Motion predictions are added to the output after the trained model recognizes
the sequence consistently for a short confirmation period. Static alphabet
letters continue to require a confident prediction for 3 seconds.
