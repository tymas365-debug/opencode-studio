/**
 * Tiny standalone pages served by Studio for Electron windows:
 *  - /quick   the Ctrl+Alt+Q quick task window (clipboard, screenshot, annotation)
 *  - /region  the fullscreen overlay that lets a person select part of the screen
 * Kept in one module so app.mjs stays readable. No external resources, inline JS only.
 */

export const QUICK_PAGE_HTML = `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Быстрая задача — OpenCode Studio</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  html, body { height: 100%; margin: 0; background: #0d0b13; color: #f5f3f9; }
  body { display: flex; flex-direction: column; font-family: "Segoe UI", system-ui, sans-serif; font-size: 13px; }
  header { display: flex; align-items: center; gap: 8px; padding: 10px 14px 8px; color: #b9b3c7; font-size: 11px; letter-spacing: .08em; text-transform: uppercase; }
  header .dot { width: 7px; height: 7px; border-radius: 50%; background: #ff3d6e; box-shadow: 0 0 10px rgba(255,61,110,.7); }
  header .hint { margin-left: auto; color: #7f7a8d; text-transform: none; letter-spacing: 0; font-size: 11px; }
  textarea { flex: 1; min-height: 74px; margin: 0 12px; padding: 10px 12px; resize: none; border-radius: 12px; border: 1px solid rgba(255,255,255,.12); outline: none; background: rgba(255,255,255,.04); color: inherit; font: inherit; font-size: 13px; line-height: 1.5; }
  textarea:focus { border-color: rgba(255,61,110,.55); }
  textarea::placeholder { color: #807a8d; }
  .shotbar { display: flex; align-items: center; gap: 10px; padding: 8px 12px 0; }
  .shotbar[hidden] { display: none; }
  .shot { position: relative; flex: 0 0 auto; border-radius: 10px; border: 1px solid rgba(255,255,255,.18); overflow: hidden; background: #000; line-height: 0; }
  .shot img { display: block; max-height: 86px; max-width: 180px; cursor: pointer; }
  .shot img:hover { opacity: .88; }
  .shot .rm { position: absolute; top: 2px; right: 2px; width: 18px; height: 18px; padding: 0; border-radius: 50%; border: 0; background: rgba(10,8,15,.8); color: #fff; font-size: 13px; line-height: 18px; cursor: pointer; }
  .shothint { color: #9d97ab; font-size: 11px; line-height: 1.35; }
  footer { display: flex; align-items: center; gap: 6px; padding: 10px 12px 12px; flex-wrap: wrap; }
  button { height: 29px; padding: 0 10px; border-radius: 9px; border: 1px solid rgba(255,255,255,.14); background: transparent; color: #b9b3c7; font: inherit; font-size: 12px; cursor: pointer; }
  button:hover { color: #fff; border-color: rgba(255,255,255,.3); }
  button.primary { background: #ff3d6e; border-color: #ff3d6e; color: #fff; font-weight: 600; }
  button.active { background: rgba(255,61,110,.16); border-color: rgba(255,61,110,.6); color: #ff8aa7; }
  .grow { flex: 1; }
  .note { color: #34d399; font-size: 11px; min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  #editor { position: fixed; inset: 0; z-index: 20; display: flex; flex-direction: column; background: #0d0b13; }
  #editor[hidden] { display: none; }
  .tools { display: flex; align-items: center; gap: 6px; padding: 8px 10px; border-bottom: 1px solid rgba(255,255,255,.1); flex-wrap: wrap; }
  .canvas-wrap { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; padding: 8px; overflow: hidden; }
  #canvas { max-width: 100%; max-height: 100%; background: #111; cursor: crosshair; touch-action: none; box-shadow: 0 0 0 1px rgba(255,255,255,.15); }
</style>
</head>
<body>
<header><span class="dot"></span><span>Быстрая задача</span><span class="hint">Ctrl+Enter — отправить · Esc — закрыть</span></header>
<textarea id="quick-text" spellcheck="false" placeholder="Что сделать? Текст из буфера уже подставлен."></textarea>
<div id="shot-bar" class="shotbar" hidden>
  <div class="shot">
    <img id="shot-thumb" data-testid="quick-shot-thumb" alt="Скриншот">
    <button type="button" id="shot-remove" class="rm" title="Убрать скриншот">×</button>
  </div>
  <div class="shothint">Нажми на картинку, чтобы нарисовать на скриншоте нужное место</div>
</div>
<footer>
  <button type="button" id="snap">Скриншот экрана</button>
  <button type="button" id="snap-region">Выделить область</button>
  <span id="note" class="note"></span>
  <span class="grow"></span>
  <button type="button" id="cancel">Отмена</button>
  <button type="button" id="send" class="primary">Отправить</button>
</footer>
<div id="editor" data-testid="quick-editor" hidden>
  <div class="tools">
    <button type="button" class="tool active" data-tool="pen">Кисть</button>
    <button type="button" class="tool" data-tool="rect" data-testid="quick-rect-tool">Прямоугольник</button>
    <button type="button" class="tool" data-tool="arrow">Стрелка</button>
    <button type="button" id="clear">Очистить</button>
    <span class="grow"></span>
    <button type="button" id="edit-cancel">Отмена</button>
    <button type="button" id="edit-done" class="primary">Готово</button>
  </div>
  <div class="canvas-wrap"><canvas id="canvas"></canvas></div>
</div>
<script>
  var area = document.getElementById("quick-text");
  var note = document.getElementById("note");
  var shotBar = document.getElementById("shot-bar");
  var thumb = document.getElementById("shot-thumb");
  var editor = document.getElementById("editor");
  var canvas = document.getElementById("canvas");
  var ctx = canvas.getContext("2d");
  var original = null;
  var shot = null;
  var tool = "pen";
  var drawing = false;
  var last = null;
  var baseImage = null;

  function say(text) { note.textContent = text || ""; }
  function prefill(text) {
    if (typeof text === "string" && text) area.value = text;
    area.focus();
    try { area.setSelectionRange(area.value.length, area.value.length); } catch (e) {}
  }
  if (window.studio && typeof window.studio.readClipboard === "function") {
    Promise.resolve(window.studio.readClipboard()).then(prefill).catch(function () { area.focus(); });
    if (typeof window.studio.onQuickPrefill === "function") {
      window.studio.onQuickPrefill(function (text) { prefill(text); });
    }
  } else {
    area.focus();
  }

  function paintShot() {
    if (shot) {
      thumb.src = shot;
      shotBar.hidden = false;
    } else {
      thumb.removeAttribute("src");
      shotBar.hidden = true;
    }
  }
  function setShot(dataUrl) {
    original = dataUrl;
    shot = dataUrl;
    paintShot();
  }

  async function takeFull() {
    try {
      var dataUrl = window.studio && window.studio.captureScreen ? await window.studio.captureScreen() : null;
      if (!dataUrl) { say("Скриншот доступен только в установленном приложении"); return; }
      setShot(dataUrl);
      say("Скриншот прикреплён — нажми на картинку, чтобы нарисовать");
    } catch (error) {
      say("Не удалось сделать скриншот");
    }
  }
  async function takeRegion() {
    try {
      var dataUrl = window.studio && window.studio.captureRegion ? await window.studio.captureRegion() : null;
      if (!dataUrl) { say("Область не выбрана"); return; }
      setShot(dataUrl);
      say("Область прикреплена — нажми на картинку, чтобы нарисовать");
    } catch (error) {
      say("Не удалось выделить область");
    }
  }
  document.getElementById("snap").addEventListener("click", takeFull);
  document.getElementById("snap-region").addEventListener("click", takeRegion);
  document.getElementById("shot-remove").addEventListener("click", function (event) {
    event.stopPropagation();
    original = null;
    shot = null;
    paintShot();
    say("");
  });

  function openEditor() {
    if (!shot) return;
    var img = new Image();
    img.onload = function () {
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      ctx.drawImage(img, 0, 0);
      editor.hidden = false;
      say("Нарисуй на скриншоте нужное место и нажми «Готово»");
    };
    img.src = shot;
  }
  thumb.addEventListener("click", openEditor);

  function pos(event) {
    var rect = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * canvas.width / Math.max(1, rect.width),
      y: (event.clientY - rect.top) * canvas.height / Math.max(1, rect.height),
    };
  }
  function strokeWidth() { return Math.max(3, Math.round(canvas.width / 360)); }
  function styleStroke() {
    ctx.strokeStyle = "#ff3d6e";
    ctx.fillStyle = "#ff3d6e";
    ctx.lineWidth = strokeWidth();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
  }
  function drawArrow(from, to) {
    var head = Math.max(14, strokeWidth() * 3.6);
    var angle = Math.atan2(to.y - from.y, to.x - from.x);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    for (var sign = -1; sign <= 1; sign += 2) {
      ctx.beginPath();
      ctx.moveTo(to.x, to.y);
      ctx.lineTo(to.x - head * Math.cos(angle + sign * 0.5), to.y - head * Math.sin(angle + sign * 0.5));
      ctx.stroke();
    }
  }
  canvas.addEventListener("pointerdown", function (event) {
    if (event.button !== 0) return;
    event.preventDefault();
    try { canvas.setPointerCapture(event.pointerId); } catch (e) {}
    drawing = true;
    last = pos(event);
    if (tool === "pen") {
      styleStroke();
      ctx.beginPath();
      ctx.moveTo(last.x, last.y);
      ctx.lineTo(last.x + 0.01, last.y + 0.01);
      ctx.stroke();
    } else {
      baseImage = ctx.getImageData(0, 0, canvas.width, canvas.height);
    }
  });
  canvas.addEventListener("pointermove", function (event) {
    if (!drawing) return;
    event.preventDefault();
    var point = pos(event);
    if (tool === "pen") {
      styleStroke();
      ctx.beginPath();
      ctx.moveTo(last.x, last.y);
      ctx.lineTo(point.x, point.y);
      ctx.stroke();
      last = point;
    } else if (baseImage) {
      ctx.putImageData(baseImage, 0, 0);
      styleStroke();
      if (tool === "rect") {
        ctx.strokeRect(last.x, last.y, point.x - last.x, point.y - last.y);
      } else if (tool === "arrow") {
        drawArrow(last, point);
      }
    }
  });
  function stopDrawing(event) {
    if (!drawing) return;
    drawing = false;
    try { canvas.releasePointerCapture(event.pointerId); } catch (e) {}
  }
  canvas.addEventListener("pointerup", stopDrawing);
  canvas.addEventListener("pointercancel", stopDrawing);

  Array.prototype.forEach.call(document.querySelectorAll(".tool"), function (button) {
    button.addEventListener("click", function () {
      tool = button.getAttribute("data-tool") || "pen";
      Array.prototype.forEach.call(document.querySelectorAll(".tool"), function (item) {
        item.classList.toggle("active", item === button);
      });
    });
  });
  document.getElementById("clear").addEventListener("click", function () {
    var img = new Image();
    img.onload = function () {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
    };
    img.src = original || shot;
  });
  document.getElementById("edit-cancel").addEventListener("click", function () {
    editor.hidden = true;
    say("");
  });
  document.getElementById("edit-done").addEventListener("click", function () {
    shot = canvas.toDataURL("image/png");
    editor.hidden = true;
    paintShot();
    say("Разметка сохранена");
    area.focus();
  });

  function send() {
    var text = area.value.trim();
    if (!text && !shot) { area.focus(); return; }
    var attachments = [];
    if (shot) {
      var comma = shot.indexOf(",");
      var bytes = comma >= 0 ? Math.round((shot.length - comma - 1) * 3 / 4) : 0;
      attachments.push({ uri: shot, name: "screenshot.png", size: bytes, kind: "upload" });
    }
    if (window.studio && typeof window.studio.submitQuickTask === "function") {
      window.studio.submitQuickTask({ text: text, attachments: attachments });
    } else {
      say("Отправка доступна в установленном приложении");
    }
  }
  function close() {
    if (window.studio && typeof window.studio.closeQuickWindow === "function") window.studio.closeQuickWindow();
    else window.close();
  }
  document.getElementById("send").addEventListener("click", send);
  document.getElementById("cancel").addEventListener("click", close);
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
      event.preventDefault();
      if (!editor.hidden) {
        editor.hidden = true;
        say("");
      } else {
        close();
      }
    } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && editor.hidden) {
      event.preventDefault();
      send();
    }
  });
</script>
</body>
</html>`

export const REGION_PAGE_HTML = `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Выделить область</title>
<style>
  html, body { margin: 0; height: 100%; overflow: hidden; background: rgba(8, 7, 12, 0.05); cursor: crosshair; user-select: none; -webkit-user-select: none; font-family: "Segoe UI", system-ui, sans-serif; }
  #box { position: fixed; display: none; border: 2px solid #ff3d6e; background: rgba(255, 61, 110, 0.12); box-shadow: 0 0 0 100vmax rgba(5, 4, 10, 0.35); pointer-events: none; }
  #hint { position: fixed; top: 18px; left: 50%; transform: translateX(-50%); padding: 6px 12px; border-radius: 999px; background: rgba(13, 11, 19, 0.9); border: 1px solid rgba(255, 255, 255, 0.14); color: #f5f3f9; font-size: 12px; pointer-events: none; white-space: nowrap; }
  #size { position: fixed; display: none; padding: 2px 6px; border-radius: 6px; background: rgba(13, 11, 19, 0.92); border: 1px solid rgba(255, 255, 255, 0.14); color: #ff8aa7; font-size: 11px; pointer-events: none; }
</style>
</head>
<body>
<div id="box"></div>
<div id="hint">Выдели область мышью · Esc — отмена</div>
<div id="size"></div>
<script>
  var start = null;
  var box = document.getElementById("box");
  var hint = document.getElementById("hint");
  var size = document.getElementById("size");
  function rectOf(event) {
    var x = Math.min(start.x, event.clientX);
    var y = Math.min(start.y, event.clientY);
    return { x: x, y: y, width: Math.abs(event.clientX - start.x), height: Math.abs(event.clientY - start.y) };
  }
  function paint(rect) {
    box.style.display = "block";
    box.style.left = rect.x + "px";
    box.style.top = rect.y + "px";
    box.style.width = rect.width + "px";
    box.style.height = rect.height + "px";
    size.style.display = "block";
    size.textContent = rect.width + " × " + rect.height;
    size.style.left = Math.min(window.innerWidth - 90, rect.x + 8) + "px";
    size.style.top = Math.max(6, rect.y - 24) + "px";
  }
  window.addEventListener("mousedown", function (event) {
    if (event.button !== 0) return;
    start = { x: event.clientX, y: event.clientY };
    hint.style.display = "none";
    paint({ x: start.x, y: start.y, width: 0, height: 0 });
  });
  window.addEventListener("mousemove", function (event) {
    if (!start) return;
    paint(rectOf(event));
  });
  window.addEventListener("mouseup", function (event) {
    if (!start) return;
    var rect = rectOf(event);
    start = null;
    if (rect.width < 4 || rect.height < 4) {
      box.style.display = "none";
      size.style.display = "none";
      hint.style.display = "block";
      return;
    }
    if (window.studio && typeof window.studio.regionDone === "function") window.studio.regionDone(rect);
  });
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && window.studio && typeof window.studio.regionCancel === "function") {
      window.studio.regionCancel();
    }
  });
</script>
</body>
</html>`
