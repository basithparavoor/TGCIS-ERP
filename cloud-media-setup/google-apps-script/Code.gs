/**
 * TGCIS ERP — Google Drive Private Media Backend (Google Apps Script)
 *
 * Deploy as Web App:
 *   Execute as: Me (your Google account)
 *   Who has access: Anyone (protected strictly by PROXY_SECRET in Script Properties!)
 *
 * Setup (Project Settings → Script Properties):
 *   PROXY_SECRET = <generate a long random 32+ char string>
 *   ROOT_FOLDER_NAME = TGCIS ERP Media   (optional)
 */

function getSecret_() {
  return PropertiesService.getScriptProperties().getProperty('PROXY_SECRET') || '';
}

function getOrCreateFolder_(parent, name) {
  var safe = String(name || 'General').replace(/[\\/:*?"<>|]/g, '_').trim().slice(0, 80) || 'General';
  var it = parent.getFoldersByName(safe);
  return it.hasNext() ? it.next() : parent.createFolder(safe);
}

function getRootFolder_() {
  var props = PropertiesService.getScriptProperties();
  var rootId = props.getProperty('ROOT_FOLDER_ID');
  if (rootId) {
    try { return DriveApp.getFolderById(rootId); } catch (_) {}
  }
  var rootName = props.getProperty('ROOT_FOLDER_NAME') || 'TGCIS ERP Media';
  var folder = getOrCreateFolder_(DriveApp.getRootFolder(), rootName);
  props.setProperty('ROOT_FOLDER_ID', folder.getId());
  return folder;
}

function jsonOut_(obj, status) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function unauthorized_() {
  return jsonOut_({ ok: false, error: 'Unauthorized' }, 401);
}

/**
 * POST: Upload a compressed photo or private document into organized Drive folder.
 * Body JSON: { secret, folder, fileName, mimeType, base64 }
 */
function doPost(e) {
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var expected = getSecret_();
    if (!expected || body.secret !== expected) return unauthorized_();

    if (!body.base64 || !body.fileName) {
      return jsonOut_({ ok: false, error: 'Missing fileName or base64 payload' }, 400);
    }

    var root = getRootFolder_();
    var subFolder = getOrCreateFolder_(root, body.folder || 'Unsorted');
    var mimeType = body.mimeType || 'application/octet-stream';
    var bytes = Utilities.base64Decode(body.base64);
    var blob = Utilities.newBlob(bytes, mimeType, String(body.fileName).replace(/[\\/:*?"<>|]/g, '_'));

    // Replace existing file with same name in same folder (e.g. photo retake)
    var existing = subFolder.getFilesByName(blob.getName());
    while (existing.hasNext()) {
      existing.next().setTrashed(true);
    }

    var file = subFolder.createFile(blob);
    // Keep strictly PRIVATE (never ANYONE_WITH_LINK)
    try {
      file.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
    } catch (_) {}

    return jsonOut_({
      ok: true,
      fileId: file.getId(),
      name: file.getName(),
      mimeType: file.getMimeType(),
      size: file.getSize(),
      folder: subFolder.getName()
    });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err && err.message ? err.message : err) }, 500);
  }
}

/**
 * GET: Stream file bytes back to the Cloudflare Worker proxy.
 * Query params: ?secret=...&fileId=...
 */
function doGet(e) {
  try {
    var params = (e && e.parameter) || {};
    var expected = getSecret_();
    if (!expected || params.secret !== expected) return unauthorized_();

    var fileId = String(params.fileId || '').trim();
    if (!fileId) return jsonOut_({ ok: false, error: 'Missing fileId' }, 400);

    var file = DriveApp.getFileById(fileId);
    var blob = file.getBlob();
    var base64 = Utilities.base64Encode(blob.getBytes());

    return jsonOut_({
      ok: true,
      fileId: fileId,
      name: file.getName(),
      mimeType: blob.getContentType() || 'application/octet-stream',
      size: file.getSize(),
      base64: base64
    });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err && err.message ? err.message : err) }, 404);
  }
}
