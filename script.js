const canvas = document.querySelector("#visualizer");
const ctx = canvas.getContext("2d");

let width;
let height;

function resizeCanvas() {
  console.log("Canvas:", width, height);
  const dpr = window.devicePixelRatio || 1;

  width = window.innerWidth;
  height = window.innerHeight;

  canvas.width = width * dpr;
  canvas.height = height * dpr;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

window.addEventListener("resize", resizeCanvas);

resizeCanvas();

let time = 0;
let lastTime = null;

let audioContext;
let analyser;
let frequencyData;
let audioSource;
const bandCount = 96;
const levels = new Float32Array(bandCount);
const temporaryLevels = new Float32Array(bandCount);
const bandStarts = [];
const bandEnds = [];
let bassEnvelope = 0;
let fieldPhase = 0;
let finePhase = 0;
let previousBass = 0;
let lastPulse = -1;
let pulseCount = 0;
const pulses = [];
let yValues = new Float32Array(0);
let noiseValues = new Float32Array(0);
let columnAmplitudes = new Float32Array(0);
const fieldStyles = [];
const fieldHueCount = 12;
const fieldShadeCount = 4;

for (let hue = 0; hue < fieldHueCount; hue++) {
  for (let shade = 0; shade < fieldShadeCount; shade++) {
    const colorHue = 190 + (135 * (hue + 0.5)) / fieldHueCount;
    fieldStyles.push(
      `hsla(${colorHue.toFixed(0)},90%,${42 + shade * 10}%,${(
        0.3 +
        shade * 0.22
      ).toFixed(2)})`,
    );
  }
}

const audio = new Audio();
audio.src = "./assets/audio/song1.mp3";
audio.loop = true;
audio.preload = "auto";

audio.addEventListener("error", () => {
  console.error("Audio konnte nicht geladen werden:", audio.error);
});

function buildFrequencyBands() {
  const nyquist = audioContext.sampleRate / 2;
  const maxFrequency = Math.min(16000, nyquist * 0.95);

  for (let index = 0; index <= bandCount; index++) {
    const frequency = 40 * Math.pow(maxFrequency / 40, index / bandCount);
    const bin = (frequency / nyquist) * analyser.frequencyBinCount;
    bandStarts[index] = Math.floor(bin);
  }

  for (let index = 0; index < bandCount; index++) {
    bandEnds[index] = Math.max(bandStarts[index] + 1, bandStarts[index + 1]);
  }
}

function fieldNoise(x, y, phase, detailPhase, fine) {
  const u = x * 1.8 + Math.sin(y * 2.2 + phase * 0.35) * 0.9;
  const v = y * 1.8 + Math.cos(x * 2 - phase * 0.3) * 0.9;

  return (
    Math.sin(u * 3.1 + v * 1.7 + phase * 0.4) * 0.5 +
    Math.sin(u * 1.3 - v * 2.9 - phase * 0.3) * 0.35 +
    Math.sin(u * 6.2 + v * 4.1 + phase * 0.7) * 0.15 +
    Math.sin(u * 9 + v * 7 + detailPhase) * fine
  );
}

function updateFieldLevels() {
  if (analyser) {
    analyser.getByteFrequencyData(frequencyData);

    for (let index = 0; index < bandCount; index++) {
      let maximum = 0;

      for (let bin = bandStarts[index]; bin < bandEnds[index]; bin++) {
        maximum = Math.max(maximum, frequencyData[bin]);
      }

      const value = Math.max(0, (maximum / 255 - 0.12) / 0.88);
      temporaryLevels[index] = Math.min(
        1,
        Math.pow(value, 1.35) * (0.85 + (0.5 * index) / bandCount),
      );
    }
  } else {
    for (let index = 0; index < bandCount; index++) {
      temporaryLevels[index] =
        (0.09 +
          0.06 * Math.sin(time * 1.2 + index * 0.3) +
          0.035 * Math.sin(time * 2.3 + index * 0.8)) *
        (1.2 - (0.7 * index) / bandCount);
    }
  }

  for (let index = 0; index < bandCount; index++) {
    const before = temporaryLevels[Math.max(0, index - 1)];
    const after = temporaryLevels[Math.min(bandCount - 1, index + 1)];
    const smooth = (before + 2 * temporaryLevels[index] + after) / 4;
    levels[index] = Math.max(smooth, levels[index] * 0.88);
  }

  let bassTotal = 0;
  for (let index = 0; index < 10; index++) bassTotal += levels[index];
  bassEnvelope = Math.max(bassTotal / 10, bassEnvelope * 0.9);
}

function drawField(deltaTime) {
  const scale = Math.min(width, height);
  let total = 0;
  let treble = 0;

  for (let index = 0; index < bandCount; index++) total += levels[index];
  for (let index = 60; index < bandCount; index++) treble += levels[index];
  total /= bandCount;
  treble /= bandCount - 60;

  fieldPhase += deltaTime * (0.5 + total * 4);
  finePhase += deltaTime * (1.2 + treble * 5);

  if (bassEnvelope - previousBass > 0.06 && bassEnvelope > 0.3 && time - lastPulse > 0.18) {
    pulseCount++;
    pulses.push({
      time: time,
      strength: Math.min(1, bassEnvelope * 1.3),
      x: width * (0.2 + 0.6 * ((pulseCount * 0.618) % 1)),
      y: height * (0.25 + 0.5 * ((pulseCount * 0.382 + 0.2) % 1)),
    });
    lastPulse = time;
    if (pulses.length > 4) pulses.shift();
  }
  previousBass = bassEnvelope;
  for (let index = pulses.length - 1; index >= 0; index--) {
    if (time - pulses[index].time > 2.2) pulses.splice(index, 1);
  }

  const rows = Math.max(40, Math.min(150, Math.round(height / 6.5)));
  const columns = Math.max(40, Math.min(200, Math.round(width / 5)));
  const xStep = width / columns;
  const yStep = height / (rows - 1);

  if (yValues.length !== columns + 1) {
    yValues = new Float32Array(columns + 1);
    noiseValues = new Float32Array(columns + 1);
    columnAmplitudes = new Float32Array(columns + 1);
  }

  for (let column = 0; column <= columns; column++) {
    const band = 6 + (column / columns) * 78;
    const lowerBand = Math.floor(band);
    const fraction = band - lowerBand;
    const level =
      levels[lowerBand] * (1 - fraction) +
      levels[Math.min(bandCount - 1, lowerBand + 1)] * fraction;
    columnAmplitudes[column] =
      height * (0.022 + 0.07 * level) * (1 + bassEnvelope * 0.8);
  }

  const fine = 0.04 + treble * 0.22;
  const hueShift = Math.sin(fieldPhase * 0.08) * 0.12;
  const paths = new Array(fieldHueCount * fieldShadeCount);

  for (let row = -2; row < rows + 2; row++) {
    const baseY = row * yStep;
    const normalizedY = baseY / scale;
    const relativeY = baseY / height;

    for (let column = 0; column <= columns; column++) {
      const x = column * xStep;
      const noise = fieldNoise(
        x / scale,
        normalizedY,
        fieldPhase,
        finePhase,
        fine,
      );
      let displacement = columnAmplitudes[column] * noise;

      for (const pulse of pulses) {
        const distance = Math.hypot(x - pulse.x, baseY - pulse.y);
        const wave = (distance - (time - pulse.time) * scale * 0.55) /
          (scale * (0.06 + (time - pulse.time) * 0.03));
        if (wave > -3 && wave < 3) {
          displacement +=
            pulse.strength *
            height *
            0.085 *
            Math.exp(-(time - pulse.time) * 1.6) *
            Math.exp(-wave * wave) *
            Math.cos(wave * 2.2);
        }
      }

      yValues[column] = baseY + displacement;
      noiseValues[column] = noise;
    }

    for (let column = 0; column < columns; column++) {
      const previous = Math.max(0, column - 1);
      const next = Math.min(columns, column + 2);
      const slope =
        Math.abs(yValues[next] - yValues[previous]) /
        ((next - previous) * xStep);
      const steepness = Math.min(1, slope * 1.5);
      let position =
        ((column + 0.5) / columns) * 0.55 +
        (1 - relativeY) * 0.3 +
        0.25 * noiseValues[column] +
        hueShift;
      position = Math.max(0, Math.min(0.999, position));

      const pathIndex =
        Math.floor(position * fieldHueCount) * fieldShadeCount +
        Math.min(fieldShadeCount - 1, Math.floor(steepness * fieldShadeCount));
      let path = paths[pathIndex];

      if (!path) {
        path = new Path2D();
        paths[pathIndex] = path;
      }
      path.moveTo(column * xStep, yValues[column]);
      path.lineTo((column + 1) * xStep, yValues[column + 1]);
    }
  }

  ctx.lineWidth = 1.1;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (let index = 0; index < paths.length; index++) {
    if (paths[index]) {
      ctx.strokeStyle = fieldStyles[index];
      ctx.stroke(paths[index]);
    }
  }
}

function animate(timestamp) {
  if (lastTime === null) {
    lastTime = timestamp;
  }

  const deltaTime = Math.min((timestamp - lastTime) / 1000, 0.05);

  lastTime = timestamp;
  time += deltaTime;

  ctx.fillStyle = "rgb(7,9,15)";
  ctx.fillRect(0, 0, width, height);
  updateFieldLevels();
  drawField(deltaTime);

  requestAnimationFrame(animate);
}

requestAnimationFrame(animate);

// --------------------------------
// AUDIO PLAYER – 3 SONGS
// --------------------------------

const songButtons = document.querySelectorAll(".song-button");

songButtons.forEach((button) => {
  button.addEventListener("click", async () => {
    try {
      const selectedSong = button.dataset.song;

      // AudioContext beim ersten Klick erstellen
      if (!audioContext) {
        const AudioContextClass =
          window.AudioContext || window.webkitAudioContext;

        audioContext = new AudioContextClass();

        analyser = audioContext.createAnalyser();
        analyser.fftSize = 2048;

        frequencyData = new Uint8Array(analyser.frequencyBinCount);
        buildFrequencyBands();

        audioSource = audioContext.createMediaElementSource(audio);

        audioSource.connect(analyser);
        analyser.connect(audioContext.destination);
      }

      await audioContext.resume();

      // Wenn derselbe Song läuft: pausieren
      if (audio.src.endsWith(selectedSong) && !audio.paused) {
        audio.pause();
        button.classList.remove("active");

        return;
      }

      // Aktuellen Song stoppen
      audio.pause();

      // Neuen Song laden
      if (!audio.src.endsWith(selectedSong)) {
        audio.src = selectedSong;
        audio.load();
      }

      // Neuen Song abspielen
      await audio.play();

      // Aktiven Button markieren
      songButtons.forEach((btn) => {
        btn.classList.remove("active");
      });

      button.classList.add("active");
    } catch (error) {
      console.error("Audiofehler:", error);
    }
  });
});

// COUNTDOWN
const countdownTarget = new Date(2027, 1, 6);
const countdownElements = {
  days: document.querySelector("#days"),
  hours: document.querySelector("#hours"),
  minutes: document.querySelector("#minutes"),
  seconds: document.querySelector("#seconds"),
};

function updateCountdown() {
  const remainingSeconds = Math.max(
    0,
    Math.floor((countdownTarget.getTime() - Date.now()) / 1000),
  );

  countdownElements.days.textContent = String(
    Math.floor(remainingSeconds / 86400),
  ).padStart(2, "0");
  countdownElements.hours.textContent = String(
    Math.floor((remainingSeconds % 86400) / 3600),
  ).padStart(2, "0");
  countdownElements.minutes.textContent = String(
    Math.floor((remainingSeconds % 3600) / 60),
  ).padStart(2, "0");
  countdownElements.seconds.textContent = String(
    remainingSeconds % 60,
  ).padStart(2, "0");

  if (remainingSeconds === 0) {
    window.clearInterval(countdownInterval);
  }
}

const countdownInterval = window.setInterval(updateCountdown, 1000);
updateCountdown();

// SCRATCH REVEAL
const scratchCanvas = document.querySelector("#artistCardScratch");
const scratchContext = scratchCanvas.getContext("2d");
const scratchOverlay = document.querySelector("#artistCardScrim");
const scratchBounds = scratchCanvas.getBoundingClientRect();
const scratchScale = window.devicePixelRatio || 1;

scratchCanvas.width = Math.round(scratchBounds.width * scratchScale);
scratchCanvas.height = Math.round(scratchBounds.height * scratchScale);
scratchContext.fillStyle = "#fff";
scratchContext.fillRect(0, 0, scratchCanvas.width, scratchCanvas.height);

function updateScratchMask() {
  const mask = `url("${scratchCanvas.toDataURL()}")`;
  scratchOverlay.style.maskImage = mask;
  scratchOverlay.style.webkitMaskImage = mask;
}

function getScratchPoint(event) {
  const bounds = scratchCanvas.getBoundingClientRect();

  return {
    x: ((event.clientX - bounds.left) / bounds.width) * scratchCanvas.width,
    y: ((event.clientY - bounds.top) / bounds.height) * scratchCanvas.height,
  };
}

let isScratching = false;
let lastScratchPoint;

scratchCanvas.addEventListener("pointerdown", (event) => {
  event.preventDefault();
  isScratching = true;
  scratchCanvas.setPointerCapture(event.pointerId);
  lastScratchPoint = getScratchPoint(event);

  const bounds = scratchCanvas.getBoundingClientRect();
  const brushScale = scratchCanvas.width / bounds.width;
  scratchContext.globalCompositeOperation = "destination-out";
  scratchContext.beginPath();
  scratchContext.arc(
    lastScratchPoint.x,
    lastScratchPoint.y,
    22 * brushScale,
    0,
    Math.PI * 2,
  );
  scratchContext.fill();
  updateScratchMask();
});

scratchCanvas.addEventListener("pointermove", (event) => {
  if (!isScratching) {
    return;
  }

  const point = getScratchPoint(event);
  const bounds = scratchCanvas.getBoundingClientRect();
  const brushScale = scratchCanvas.width / bounds.width;

  scratchContext.lineWidth = 44 * brushScale;
  scratchContext.lineCap = "round";
  scratchContext.lineJoin = "round";
  scratchContext.beginPath();
  scratchContext.moveTo(lastScratchPoint.x, lastScratchPoint.y);
  scratchContext.lineTo(point.x, point.y);
  scratchContext.stroke();

  lastScratchPoint = point;
  updateScratchMask();
});

scratchCanvas.addEventListener("pointerup", () => {
  isScratching = false;
});

scratchCanvas.addEventListener("pointercancel", () => {
  isScratching = false;
});

updateScratchMask();
