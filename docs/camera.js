const portraitRatio = 4 / 5;

function portraitCrop(width, height, position = .5) {
  const cropWidth = Math.min(width, height * portraitRatio);
  const cropHeight = Math.min(height, width / portraitRatio);
  return {
    x: (width - cropWidth) * position,
    y: (height - cropHeight) * position,
    width: cropWidth,
    height: cropHeight
  };
}

function viewfinderCrop(video, guide) {
  const preview = video.getBoundingClientRect();
  const frame = guide.getBoundingClientRect();
  // The live video is centered and scaled to cover its element.
  const scale = Math.max(preview.width / video.videoWidth, preview.height / video.videoHeight);
  const width = Math.min(frame.width, frame.height * portraitRatio) / scale;
  const height = width / portraitRatio;
  return { x: (video.videoWidth - width) / 2, y: (video.videoHeight - height) / 2, width, height };
}

async function makeJpeg(source, crop) {
  const canvas = document.createElement("canvas");
  const units = Math.max(1, Math.floor(Math.min(crop.width / 4, crop.height / 5, 320)));
  canvas.width = units * 4;
  canvas.height = units * 5;
  canvas.getContext("2d", { alpha: false }).drawImage(
    source, crop.x, crop.y, crop.width, crop.height, 0, 0, canvas.width, canvas.height
  );
  const photo = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", .83));
  if (!photo) throw new Error("Couldn’t prepare that photo.");
  return photo;
}

async function readPhoto(file) {
  if (file.size > 25 * 1024 * 1024) throw new Error("Choose a photo smaller than 25 MB.");
  try {
    return await createImageBitmap(file);
  } catch {
    throw new Error("Couldn’t open that photo. Try a JPEG, PNG or WebP.");
  }
}

function stopTracks(stream) {
  stream?.getTracks().forEach(track => track.stop());
}

export function attachCamera(form) {
  const query = selector => form.querySelector(selector);
  const frame = query(".camera-frame");
  const video = query("video");
  const preview = query("#preview");
  const start = query("#take-photo");
  const stop = query("#stop-camera");
  const shutter = query("#shutter");
  const choose = query("#choose-photo");
  const picker = query("#photo-file");
  const cropControl = query(".crop-control");
  const cropLabel = cropControl.querySelector("span");
  const cropPosition = cropControl.querySelector("input");
  const status = query(".form-status");
  const details = query(".photo-details");
  let selected;
  let sourceBitmap;
  let previewUrl;
  let stream;
  let request = 0;
  let locked = false;

  function setMode(mode) {
    frame.dataset.mode = mode;
    video.hidden = mode !== "live";
    preview.hidden = mode !== "review";
    shutter.hidden = mode !== "live";
    shutter.disabled = locked || mode !== "live" || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA;
    start.hidden = mode === "starting" || mode === "live";
    start.disabled = locked || mode === "processing";
    start.lastChild.textContent = selected ? " Retake" : " Start camera";
    stop.hidden = mode !== "live" && mode !== "starting";
    choose.disabled = locked || mode === "processing";
    cropControl.hidden = mode !== "review" || !sourceBitmap || sourceBitmap.width * 5 === sourceBitmap.height * 4;
    cropPosition.disabled = locked;
    details.hidden = mode !== "review";
    details.disabled = details.hidden;
  }

  function stopCamera() {
    request++;
    stopTracks(stream);
    stream = undefined;
    video.srcObject = null;
  }

  function restore(message = "") {
    status.textContent = message;
    setMode(selected ? "review" : "ready");
  }

  function clearPhoto() {
    sourceBitmap?.close();
    sourceBitmap = undefined;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }

  function positionPreview() {
    const position = cropPosition.value + "%";
    preview.style.objectPosition = sourceBitmap && sourceBitmap.width / sourceBitmap.height < portraitRatio
      ? "50% " + position : position + " 50%";
  }

  function setPhoto(photo, bitmap) {
    clearPhoto();
    selected = photo;
    sourceBitmap = bitmap;
    previewUrl = URL.createObjectURL(photo);
    preview.src = previewUrl;
    cropPosition.value = 50;
    if (sourceBitmap) {
      cropLabel.textContent = sourceBitmap.width / sourceBitmap.height > portraitRatio
        ? "Move crop left or right" : "Move crop up or down";
    }
    positionPreview();
    restore();
    (cropControl.hidden ? preview : cropPosition).focus({ preventScroll: true });
  }

  cropPosition.addEventListener("input", positionPreview);

  start.addEventListener("click", async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      restore("Live camera unavailable. Choose a photo instead.");
      return;
    }
    const id = ++request;
    setMode("starting");
    status.textContent = "Starting camera…";
    try {
      const next = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1600 }, height: { ideal: 1200 } }
      });
      if (id !== request) {
        stopTracks(next);
        return;
      }
      stream = next;
      stream.getVideoTracks()[0].addEventListener("ended", () => {
        if (id === request) {
          stopCamera();
          restore("Camera disconnected. Choose a photo or try again.");
        }
      }, { once: true });
      video.srcObject = stream;
      setMode("live");
      await video.play();
      if (id === request) {
        shutter.disabled = false;
        status.textContent = "";
        shutter.focus();
      }
    } catch (error) {
      if (id !== request) return;
      stopCamera();
      restore(error.name === "NotAllowedError"
        ? "Camera permission is off. Allow access or choose a photo."
        : "Couldn’t start the camera. Choose a photo or try again.");
      start.focus();
    }
  });

  stop.addEventListener("click", () => {
    stopCamera();
    restore();
    start.focus();
  });

  shutter.addEventListener("click", async () => {
    if (!stream || shutter.disabled || !video.videoWidth) return;
    shutter.disabled = true;
    const id = request;
    try {
      const photo = await makeJpeg(video, viewfinderCrop(video, query(".camera-hud")));
      if (id !== request) return;
      stopCamera();
      setPhoto(photo);
    } catch {
      if (id === request) {
        status.textContent = "Couldn’t take that photo. Try again.";
        shutter.disabled = false;
      }
    }
  });

  choose.addEventListener("click", () => picker.click());
  picker.addEventListener("change", async () => {
    const [file] = picker.files;
    picker.value = "";
    if (!file) return;
    stopCamera();
    const id = request;
    setMode("processing");
    status.textContent = "Preparing photo…";
    try {
      const bitmap = await readPhoto(file);
      if (id === request) setPhoto(file, bitmap);
      else bitmap.close();
    } catch (error) {
      if (id === request) {
        restore(error.message);
        choose.focus();
      }
    }
  });

  return {
    async photo() {
      if (!sourceBitmap) return selected;
      const crop = portraitCrop(sourceBitmap.width, sourceBitmap.height, cropPosition.valueAsNumber / 100);
      return makeJpeg(sourceBitmap, crop);
    },
    setLocked(value) {
      locked = value;
      setMode(frame.dataset.mode);
    },
    dispose() {
      stopCamera();
      clearPhoto();
    }
  };
}
