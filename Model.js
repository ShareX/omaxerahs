// Pure queue, path, and JSON helpers for the OmaXerahs service.
// Qt-free so tests can load this file under node without QML.

var PLUGIN_ID = "io.github.sharex.omaxerahs"
var SCHEMA_VERSION = 1
var QUEUE_BOUND = 8
var CAPTURE_MODES = ["smart", "region", "windows", "fullscreen"]
var TRANSIENT_CODES = ["network", "timeout"]
var NO_AUTO_RETRY_CODES = ["auth", "not_ready", "secret_store"]
var CAPTURE_DELAY_MIN = 0
var CAPTURE_DELAY_MAX = 60
var CAPTURE_DELAY_DEFAULT = 3
var RECENT_LIMIT = 3
var RECENT_APPS = ["XerahS", "ShareX"]
var IMAGE_EXTENSION = /\.(png|jpe?g|webp|gif|bmp)$/i
var SCREENSHOT_BASENAME = /^screenshot-[0-9]{4}-[0-9]{2}-[0-9]{2}_[0-9]{2}-[0-9]{2}-[0-9]{2}(?:-[A-Za-z0-9_-]+)?\.png$/

function isCaptureMode(mode) {
  var value = String(mode === undefined || mode === null ? "" : mode)
  for (var i = 0; i < CAPTURE_MODES.length; i++) {
    if (CAPTURE_MODES[i] === value) return true
  }
  return false
}

function clampDelaySeconds(value) {
  var n = Number(value)
  if (!isFinite(n) || isNaN(n)) return CAPTURE_DELAY_DEFAULT
  n = Math.floor(n)
  if (n < CAPTURE_DELAY_MIN) return CAPTURE_DELAY_MIN
  if (n > CAPTURE_DELAY_MAX) return CAPTURE_DELAY_MAX
  return n
}

function basename(path) {
  var value = String(path === undefined || path === null ? "" : path)
  var cut = value.lastIndexOf("/")
  if (cut === -1) cut = value.lastIndexOf("\\")
  return cut === -1 ? value : value.substring(cut + 1)
}

function isHttpUrl(url) {
  if (typeof url !== "string") return false
  return url.indexOf("http://") === 0 || url.indexOf("https://") === 0
}

function hostFromUrl(url) {
  if (!isHttpUrl(url)) return ""
  var rest = url.substring(url.indexOf("://") + 3)
  var slash = rest.indexOf("/")
  var hostport = slash === -1 ? rest : rest.substring(0, slash)
  var at = hostport.lastIndexOf("@")
  if (at !== -1) hostport = hostport.substring(at + 1)
  return hostport
}

function errorObject(code, message) {
  return {
    ok: false,
    error: {
      code: String(code || "provider"),
      message: String(message || code || "error")
    }
  }
}

function errorJson(code, message) {
  return JSON.stringify(errorObject(code, message))
}

function acceptedJson(state, extra) {
  var payload = {
    ok: true,
    accepted: true,
    schemaVersion: SCHEMA_VERSION,
    pluginId: PLUGIN_ID,
    state: String(state || "")
  }
  if (extra && typeof extra === "object") {
    for (var key in extra) payload[key] = extra[key]
  }
  return JSON.stringify(payload)
}

function parseOneJsonObject(text) {
  var raw = String(text === undefined || text === null ? "" : text)
  var trimmed = raw.replace(/^\uFEFF/, "").trim()
  if (!trimmed) return errorObject("invalid_json", "stdout was empty")

  var value
  try {
    value = JSON.parse(trimmed)
  } catch (e) {
    return errorObject("invalid_json", "stdout was not exactly one JSON object")
  }

  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return errorObject("invalid_json", "stdout was not a JSON object")
  }

  return { ok: true, value: value }
}

function acceptUpload(exitCode, stdout) {
  var parsed = parseOneJsonObject(stdout)
  if (Number(exitCode) !== 0) {
    if (parsed.ok && parsed.value && parsed.value.error) {
      return errorObject(parsed.value.error.code || "provider", parsed.value.error.message || "omaxerahs upload failed")
    }
    if (!parsed.ok) return parsed
    return errorObject("provider", "omaxerahs upload failed")
  }

  if (!parsed.ok) return parsed
  var value = parsed.value
  if (value.ok !== true) {
    if (value.error) {
      return errorObject(value.error.code || "provider", value.error.message || "upload was not successful")
    }
    return errorObject("provider", "upload was not successful")
  }

  if (!isHttpUrl(value.url)) {
    return errorObject("provider", "upload result did not include an http(s) URL")
  }

  return { ok: true, value: value }
}

function validateImagePath(path) {
  var value = String(path === undefined || path === null ? "" : path)
  if (value !== value.trim()) {
    return errorObject("invalid_path", "path has surrounding whitespace")
  }
  if (!value) return errorObject("invalid_path", "path is empty")
  if (value.indexOf("\0") !== -1 || value.indexOf("\n") !== -1 || value.indexOf("\r") !== -1) {
    return errorObject("invalid_path", "path contains invalid characters")
  }
  if (value.charAt(0) !== "/") {
    return errorObject("invalid_path", "path is not absolute")
  }
  return { ok: true, path: value, filename: basename(value) }
}

function validateScreenshotPath(path) {
  var check = validateImagePath(path)
  if (!check.ok) return check
  if (!SCREENSHOT_BASENAME.test(check.filename)) {
    return errorObject("invalid_path", "basename is not an Omarchy screenshot PNG")
  }
  return check
}

// Uploads accept the plugin's own captures, plus images the user picked from
// the recent list (XerahS and ShareX use their own file names).
function validateUploadPath(path, chosen) {
  var check = validateImagePath(path)
  if (!check.ok) return check
  if (chosen && chosen.hasOwnProperty(check.path) && IMAGE_EXTENSION.test(check.filename)) return check
  return validateScreenshotPath(path)
}

function parseRecent(stdout) {
  var parsed = parseOneJsonObject(stdout)
  if (!parsed.ok) return parsed
  if (parsed.value.ok !== true || !Array.isArray(parsed.value.items)) {
    return errorObject("invalid_json", "recent list had no items")
  }
  var items = []
  for (var i = 0; i < parsed.value.items.length && items.length < RECENT_LIMIT; i++) {
    var row = parsed.value.items[i]
    if (!row || typeof row !== "object") continue
    var check = validateImagePath(row.path)
    if (!check.ok || !IMAGE_EXTENSION.test(check.filename)) continue
    items.push({
      path: check.path,
      filename: check.filename,
      time: Number(row.time) > 0 ? Number(row.time) : 0,
      app: RECENT_APPS.indexOf(row.app) === -1 ? "" : row.app,
      url: isHttpUrl(row.url) && !/\s/.test(row.url) ? row.url : ""
    })
  }
  return { ok: true, items: items }
}

function recentDetail(item, timeText) {
  var parts = []
  if (timeText) parts.push(String(timeText))
  if (item && item.app) parts.push(item.app)
  parts.push(item && item.url ? "uploaded" : "not uploaded")
  return parts.join(" · ")
}

function recentMenu(item) {
  if (!item) return []
  var rows = []
  if (item.url) rows.push({ id: "copy-url", label: "Copy URL" })
  rows.push({ id: "copy-path", label: "Copy file path" })
  rows.push({ id: "copy-image", label: "Copy image" })
  if (item.url) rows.push({ id: "open-url", label: "Open URL" })
  rows.push({ id: "open-image", label: "Open image" })
  rows.push({ id: "show-folder", label: "Show in folder" })
  if (!item.url) rows.push({ id: "upload", label: "Upload with XerahS" })
  return rows
}

function findRecent(items, path) {
  var list = Array.isArray(items) ? items : []
  for (var i = 0; i < list.length; i++) {
    if (list[i] && list[i].path === path) return list[i]
  }
  return null
}

function fileUrl(path) {
  return "file://" + String(path || "").split("/").map(encodeURIComponent).join("/")
}

function capabilitiesCompatible(obj) {
  if (!obj || typeof obj !== "object") return false
  if (Number(obj.schemaVersion) !== SCHEMA_VERSION) return false
  var min = obj.minPluginProtocol
  if (min !== undefined && min !== null && Number(min) > 1) return false
  if (!Array.isArray(obj.capabilities)) return false
  var doctorImage = false
  var uploadImage = false
  for (var i = 0; i < obj.capabilities.length; i++) {
    if (obj.capabilities[i] === "doctor.image") doctorImage = true
    if (obj.capabilities[i] === "upload.image") uploadImage = true
  }
  return doctorImage && uploadImage
}

function doctorReady(obj) {
  return !!(obj && obj.ok === true && obj.image && obj.image.ready === true)
}

function isTransientError(code) {
  var value = String(code || "")
  for (var i = 0; i < TRANSIENT_CODES.length; i++) {
    if (TRANSIENT_CODES[i] === value) return true
  }
  return false
}

function noAutoRetry(code) {
  var value = String(code || "")
  for (var i = 0; i < NO_AUTO_RETRY_CODES.length; i++) {
    if (NO_AUTO_RETRY_CODES[i] === value) return true
  }
  return false
}

function retryDelayMs(attemptsAlreadyMade) {
  if (Number(attemptsAlreadyMade) <= 1) return 2000
  return 8000
}

function canRetryAttempt(attemptsAlreadyMade, code) {
  if (noAutoRetry(code) || !isTransientError(code)) return false
  return Number(attemptsAlreadyMade) < 3
}

function queueContains(queue, path) {
  var list = Array.isArray(queue) ? queue : []
  for (var i = 0; i < list.length; i++) {
    if (list[i] && list[i].path === path) return true
  }
  return false
}

function isClaimed(queue, inFlightPath, path) {
  if (!path) return false
  if (inFlightPath && inFlightPath === path) return true
  return queueContains(queue, path)
}

function canEnqueue(queue, inFlightPath, path, chosen) {
  var check = validateUploadPath(path, chosen)
  if (!check.ok) return check
  if (isClaimed(queue, inFlightPath, check.path)) {
    return errorObject("duplicate", "path is already queued or in flight")
  }
  var list = Array.isArray(queue) ? queue : []
  if (list.length >= QUEUE_BOUND) {
    return errorObject("queue_full", "Upload queue is full (" + QUEUE_BOUND + ")")
  }
  return { ok: true, path: check.path, filename: check.filename }
}

function enqueue(queue, path, attempts) {
  var list = Array.isArray(queue) ? queue.slice() : []
  list.push({
    path: path,
    attempts: Number(attempts || 0)
  })
  return list
}

function dequeue(queue) {
  var list = Array.isArray(queue) ? queue : []
  if (list.length === 0) return { queue: list, item: null }
  return { queue: list.slice(1), item: list[0] }
}

function claimPath(claimed, path) {
  var next = {}
  var existing = claimed && typeof claimed === "object" ? claimed : {}
  for (var key in existing) next[key] = existing[key]
  next[path] = true
  return next
}

function readinessMessage(code) {
  switch (String(code || "")) {
    case "ready":
      return ""
    case "cli_missing":
      return "omaxerahs is not on PATH. Install native XerahS so /usr/bin/omaxerahs exists."
    case "cli_incompatible":
      return "omaxerahs is too old or incompatible. Update the native XerahS package."
    case "cli_flatpak":
      return "Flatpak XerahS is not supported. Install native xerahs so /usr/bin/omaxerahs is on PATH."
    case "image_not_ready":
      return "Configure an image or file destination in XerahS (Settings > Destination Settings), then run omaxerahs doctor --json."
    case "secret_store":
      return "The XerahS secret store is not ready. Unlock libsecret or re-enter destination credentials."
    case "secret_store_fallback":
      return "XerahS is using the AES secret-store fallback instead of libsecret."
    default:
      return "OmaXerahs is not ready."
  }
}

function errorMessage(code) {
  switch (String(code || "")) {
    case "":
      return ""
    case "timeout":
      return "Timed out waiting for capture or upload."
    case "network":
      return "Network error while uploading screenshot."
    case "auth":
      return "Destination authentication failed. Check credentials in XerahS."
    case "not_ready":
      return "No usable image or file destination is configured in XerahS."
    case "secret_store":
      return "XerahS could not access the secret store."
    case "invalid_path":
      return "Captured screenshot path could not be verified."
    case "invalid_json":
      return "Unexpected output from omaxerahs CLI."
    case "queue_full":
      return "Upload queue is full."
    case "cancelled":
      return "Operation was cancelled."
    case "provider":
      return "Capture or upload provider reported an error."
    default:
      return "Last operation failed (" + String(code) + ")."
  }
}

function lastResult(fields) {
  var src = fields && typeof fields === "object" ? fields : {}
  return {
    ok: src.ok === true,
    localPath: src.localPath ? String(src.localPath) : "",
    host: src.host ? String(src.host) : "",
    filename: src.filename ? String(src.filename) : "",
    at: src.at ? String(src.at) : "",
    errorCode: src.errorCode === undefined ? null : src.errorCode
  }
}

function persistableLast(last) {
  var row = lastResult(last)
  return {
    ok: row.ok,
    localPath: row.localPath,
    host: row.host,
    filename: row.filename,
    at: row.at,
    errorCode: row.errorCode
  }
}

function statusPayload(fields) {
  var src = fields && typeof fields === "object" ? fields : {}
  return {
    schemaVersion: SCHEMA_VERSION,
    pluginId: PLUGIN_ID,
    state: String(src.state || "not_ready"),
    readiness: String(src.readiness || "cli_missing"),
    queueLength: Number(src.queueLength || 0),
    copyUrlToClipboard: src.copyUrlToClipboard !== false,
    notifyOnComplete: src.notifyOnComplete !== false,
    openUrlOnNotificationClick: src.openUrlOnNotificationClick === true,
    captureMode: isCaptureMode(src.captureMode) ? String(src.captureMode) : "smart",
    delaySeconds: clampDelaySeconds(src.delaySeconds),
    countdownRemaining: Number(src.countdownRemaining || 0),
    last: src.last === undefined ? null : src.last
  }
}

if (typeof module !== "undefined") {
  module.exports = {
    PLUGIN_ID: PLUGIN_ID,
    SCHEMA_VERSION: SCHEMA_VERSION,
    QUEUE_BOUND: QUEUE_BOUND,
    CAPTURE_MODES: CAPTURE_MODES,
    CAPTURE_DELAY_MIN: CAPTURE_DELAY_MIN,
    CAPTURE_DELAY_MAX: CAPTURE_DELAY_MAX,
    CAPTURE_DELAY_DEFAULT: CAPTURE_DELAY_DEFAULT,
    SCREENSHOT_BASENAME: SCREENSHOT_BASENAME,
    isCaptureMode: isCaptureMode,
    clampDelaySeconds: clampDelaySeconds,
    basename: basename,
    isHttpUrl: isHttpUrl,
    hostFromUrl: hostFromUrl,
    errorObject: errorObject,
    errorJson: errorJson,
    acceptedJson: acceptedJson,
    parseOneJsonObject: parseOneJsonObject,
    acceptUpload: acceptUpload,
    validateScreenshotPath: validateScreenshotPath,
    capabilitiesCompatible: capabilitiesCompatible,
    doctorReady: doctorReady,
    isTransientError: isTransientError,
    noAutoRetry: noAutoRetry,
    retryDelayMs: retryDelayMs,
    canRetryAttempt: canRetryAttempt,
    queueContains: queueContains,
    isClaimed: isClaimed,
    canEnqueue: canEnqueue,
    enqueue: enqueue,
    dequeue: dequeue,
    claimPath: claimPath,
    RECENT_LIMIT: RECENT_LIMIT,
    validateUploadPath: validateUploadPath,
    parseRecent: parseRecent,
    recentDetail: recentDetail,
    recentMenu: recentMenu,
    findRecent: findRecent,
    fileUrl: fileUrl,
    readinessMessage: readinessMessage,
    errorMessage: errorMessage,
    lastResult: lastResult,
    persistableLast: persistableLast,
    statusPayload: statusPayload
  }
}
