async function makeJpeg(source, width, height, crop = { x: 0, y: 0, width, height }) {
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 1600 / Math.max(crop.width, crop.height));
  canvas.width = Math.max(1, Math.round(crop.width * scale));
  canvas.height = Math.max(1, Math.round(crop.height * scale));
  canvas.getContext("2d", { alpha: false }).drawImage(
    source, crop.x, crop.y, crop.width, crop.height, 0, 0, canvas.width, canvas.height
  );
  const photo = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", .83));
  if (!photo) throw new Error("Couldn’t prepare that photo.");
  return photo;
}

async function readPhoto(file) {
  if (file.size > 25 * 1024 * 1024) throw new Error("Choose a photo smaller than 25 MB.");
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("Couldn’t open that photo. Try a JPEG, PNG or WebP.");
  }
  try {
    return await makeJpeg(bitmap, bitmap.width, bitmap.height);
  } finally {
    bitmap.close();
  }
}

function captureFrame(video) {
  const width = video.videoWidth;
  const height = video.videoHeight;
  const frameRatio = video.clientWidth / video.clientHeight;
  const cropWidth = Math.min(width, height * frameRatio);
  const cropHeight = Math.min(height, width / frameRatio);
  return makeJpeg(video, width, height, {
    x: (width - cropWidth) / 2, y: (height - cropHeight) / 2,
    width: cropWidth, height: cropHeight
  });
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
  const status = query(".form-status");
  const details = query(".photo-details");
  let selected;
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

  function setPhoto(photo) {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    selected = photo;
    previewUrl = URL.createObjectURL(photo);
    preview.src = previewUrl;
    restore();
    query('input[name="handle"], input[name="car"]').focus();
  }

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
      const photo = await captureFrame(video);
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
      const photo = await readPhoto(file);
      if (id === request) setPhoto(photo);
    } catch (error) {
      if (id === request) {
        restore(error.message);
        choose.focus();
      }
    }
  });

  return {
    photo: () => frame.dataset.mode === "review" ? selected : undefined,
    setLocked(value) {
      locked = value;
      setMode(frame.dataset.mode);
    },
    dispose() {
      stopCamera();
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    }
  };
}
