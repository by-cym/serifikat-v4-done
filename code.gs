// =========================================================================
// E-PKL PRO — BACKEND GOOGLE APPS SCRIPT (AUTO-DETECT SHEET, SUBFOLDER FOTO 3x4 & PDF)
// =========================================================================

const CERT_FOLDER_NAME = 'sertifikat PKL';
const PHOTO_FOLDER_NAME = 'Foto Peserta PKL';
const DB_SPREADSHEET_NAME = 'Database_EPKL_Pro';
const SHEET_STUDENTS = 'Peserta_PKL';
const SHEET_SETTINGS = 'Pengaturan';

// OPSIONAL (isi jika di Drive ada duplikat nama spreadsheet/folder agar 100% tepat sasaran):
// Contoh ID folder dari URL https://drive.google.com/drive/folders/INI_ID_NYA -> tempel INI_ID_NYA
const TARGET_SPREADSHEET_ID = '';
const TARGET_PHOTO_FOLDER_ID = '1M_eU9qZEGgbVyk8FmhzexiJP2h-2Ky_t';

// 27 Kolom Resmi Sheet Peserta_PKL (termasuk ID dan FotoURL)
const STUDENT_HEADERS = [
  'No',
  'NIS',
  'Nama',
  'Jurusan',
  'Nama perusahaan',
  'Tgl lahir',
  'Tempat lahir',
  'Disiplin kerja',
  'Kemajuan dan motifasi kerja',
  'Kualitas kerja',
  'Inisatif kerja dan keaktifan kerja',
  'Prilaku',
  'Rata-rata Industri',
  'Sistematika penulisan laporan',
  'Penggunaan bahasa indonesia',
  'Kelengkapan lampuran',
  'Ditik dan jilid rapih',
  'Rata-rata Laporan',
  'Sikap',
  'Teori',
  'Praktik',
  'Kemampuan mengemukankan pendapat',
  'Rata-rata Sidang',
  'Nilai akhir',
  'Hasil',
  'ID',
  'FotoURL'
];

const ASSET_FILE_MAP = {
  logoBase64: 'Asset_Logo_Sekolah.png',
  tutwuriBase64: 'Asset_Logo_TutWuri.png',
  capBase64: 'Asset_Cap_Sekolah.png',
  ttdKepsekBase64: 'Asset_TTD_Kepsek.png',
  ttdSigner2Base64: 'Asset_TTD_Signer2.png'
};

// ==================== ENDPOINT GET (MUAT DATA, FOTO & ASET) ====================
// ==================== ENDPOINT GET (MUAT DATA, FOTO & ASET) ====================
function doGet(e) {
  try {
    const ctx = getWorkspaceContext_();
    const students = readStudentsFromSheet_(ctx.studentSheet, ctx.certFolder, ctx.photoFolder);
    const settings = readSettingsFromSheet_(ctx.settingSheet);
    const assets = readAssetsFromFolder_(ctx.certFolder);

    Object.keys(assets).forEach(key => {
      settings[key] = assets[key];
    });

    settings.driveFolderId = ctx.certFolder.getId();
    settings.driveFolderName = ctx.certFolder.getName();
    settings.driveFolderUrl = ctx.certFolder.getUrl();
    settings.photoFolderId = ctx.photoFolder.getId();
    settings.photoFolderName = ctx.photoFolder.getName();
    settings.photoFolderUrl = ctx.photoFolder.getUrl();

    return jsonResponse_({
      status: 'success',
      codeVersion: 'v2-folder-foto',
      students: students,
      settings: settings,
      spreadsheetUrl: ctx.ss.getUrl(),
      activeSheetName: ctx.studentSheet.getName(),
      folderInfo: {
        id: ctx.certFolder.getId(),
        name: ctx.certFolder.getName(),
        url: ctx.certFolder.getUrl(),
        photoFolderId: ctx.photoFolder.getId(),
        photoFolderName: ctx.photoFolder.getName(),
        photoFolderUrl: ctx.photoFolder.getUrl()
      }
    });
  } catch (err) {
    return jsonResponse_({
      status: 'error',
      message: err.message || String(err)
    });
  }
}

// ==================== ENDPOINT POST (SIMPAN DATA, FOTO 3x4, ASET & PDF) ====================
// ==================== ENDPOINT POST (SIMPAN DATA, FOTO 3x4, ASET & PDF) ====================
function doPost(e) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    return jsonResponse_({
      status: 'error',
      message: 'Server sedang sibuk memproses permintaan lain. Silakan coba lagi.'
    });
  }

  try {
    const rawBody = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const payload = JSON.parse(rawBody);
    const action = payload.action || '';
    const ctx = getWorkspaceContext_();

    if (action === 'saveStudentPhoto') {
      return jsonResponse_(handleSaveStudentPhoto_(ctx, payload));
    }

    if (action === 'getPhotoBase64') {
      const fileId = String(payload.fileId || '').trim();
      if (!fileId) {
        return jsonResponse_({ status: 'error', message: 'fileId kosong' });
      }

      let file;
      try {
        file = DriveApp.getFileById(fileId);
      } catch (fileErr) {
        return jsonResponse_({ status: 'error', message: 'File tidak ditemukan atau akses ditolak.' });
      }

      if (file.isTrashed()) {
        return jsonResponse_({ status: 'error', message: 'File foto sudah dihapus.' });
      }

      const allowedFolderIds = [ctx.certFolder.getId(), ctx.photoFolder.getId()];
      let isAllowed = false;
      const parents = file.getParents();
      while (parents.hasNext()) {
        if (allowedFolderIds.indexOf(parents.next().getId()) !== -1) {
          isAllowed = true;
          break;
        }
      }

      const blob = file.getBlob();
      const mime = blob.getContentType() || '';
      if (!isAllowed || mime.indexOf('image/') !== 0) {
        return jsonResponse_({ status: 'error', message: 'Akses file tidak diizinkan.' });
      }

      const base64 = Utilities.base64Encode(blob.getBytes());
      return jsonResponse_({
        status: 'success',
        dataUrl: 'data:' + mime + ';base64,' + base64
      });
    }

    if (action === 'uploadAsset') {
      const assetKey = String(payload.assetKey || '');
      const dataUrl = String(payload.dataUrl || '');
      const fileName = ASSET_FILE_MAP[assetKey];
      if (!fileName) {
        return jsonResponse_({ status: 'error', message: 'Kunci aset tidak dikenal: ' + assetKey });
      }

      if (dataUrl && dataUrl.indexOf(';base64,') === -1) {
        return jsonResponse_({
          status: 'error',
          message: 'Format data gambar aset tidak valid (harus Data URL Base64).'
        });
      }

      removeFilesByNameInFolder_(ctx.certFolder, fileName);

      if (dataUrl) {
        const blob = dataUrlToBlob_(dataUrl, fileName);
        const file = ctx.certFolder.createFile(blob);
        setFilePublicView_(file);
      }

      return jsonResponse_({
        status: 'success',
        folderUrl: ctx.certFolder.getUrl()
      });
    }

    if (action === 'saveCertificatePdf') {
      const fileName = String(payload.fileName || 'Sertifikat_PKL.pdf').trim();
      const pdfBase64 = String(payload.pdfBase64 || '').trim();
      if (!pdfBase64) {
        return jsonResponse_({ status: 'error', message: 'Data PDF kosong' });
      }

      removeFilesByNameInFolder_(ctx.certFolder, fileName);
      const bytes = Utilities.base64Decode(pdfBase64);
      const blob = Utilities.newBlob(bytes, 'application/pdf', fileName);
      const file = ctx.certFolder.createFile(blob);
      setFilePublicView_(file);

      return jsonResponse_({
        status: 'success',
        fileId: file.getId(),
        fileUrl: file.getUrl(),
        folderUrl: ctx.certFolder.getUrl()
      });
    }

    if (action === 'upsertStudent') {
      const result = upsertStudentsInSheet_(ctx.studentSheet, [payload.student]);
      return jsonResponse_({
        status: 'success',
        spreadsheetUrl: ctx.ss.getUrl(),
        activeSheetName: ctx.studentSheet.getName(),
        updatedCount: result.updatedCount,
        appendedCount: result.appendedCount,
        totalRows: result.totalRows
      });
    }

    if (action === 'upsertStudents') {
      const result = upsertStudentsInSheet_(ctx.studentSheet, payload.students);
      return jsonResponse_({
        status: 'success',
        spreadsheetUrl: ctx.ss.getUrl(),
        activeSheetName: ctx.studentSheet.getName(),
        updatedCount: result.updatedCount,
        appendedCount: result.appendedCount,
        totalRows: result.totalRows
      });
    }

    if (action === 'deleteStudent') {
      const deleted = deleteStudentInSheet_(ctx.studentSheet, payload.studentId, payload.nis);
      return jsonResponse_({
        status: 'success',
        spreadsheetUrl: ctx.ss.getUrl(),
        activeSheetName: ctx.studentSheet.getName(),
        deleted: deleted
      });
    }

    if (action === 'syncAll') {
      writeStudentsToSheet_(ctx.studentSheet, payload.students, {
        allowEmpty: Boolean(payload.allowEmpty)
      });
      writeSettingsToSheet_(ctx.settingSheet, payload.settings || {}, ctx.certFolder, ctx.photoFolder);

      return jsonResponse_({
        status: 'success',
        spreadsheetUrl: ctx.ss.getUrl(),
        activeSheetName: ctx.studentSheet.getName(),
        savedCount: Array.isArray(payload.students) ? payload.students.length : 0,
        folderInfo: {
          id: ctx.certFolder.getId(),
          name: ctx.certFolder.getName(),
          url: ctx.certFolder.getUrl(),
          photoFolderId: ctx.photoFolder.getId(),
          photoFolderName: ctx.photoFolder.getName(),
          photoFolderUrl: ctx.photoFolder.getUrl()
        }
      });
    }

    return jsonResponse_({
      status: 'error',
      message: 'Action tidak dikenali: ' + action
    });
  } catch (err) {
    return jsonResponse_({
      status: 'error',
      message: err.message || String(err)
    });
  } finally {
    lock.releaseLock();
  }
}

// ==================== SIMPAN PAS FOTO 3x4 KE SUBFOLDER & UPDATE KOLOM FotoURL ====================
function sanitizePhotoNis_(raw) {
  return String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '').replace(/_+/g, '_');
}

function extractFileIdFromUrl_(url) {
  const str = String(url || '').trim();
  const matchD = str.match(/\/d\/([a-zA-Z0-9_-]+)/);
  if (matchD && matchD[1]) return matchD[1];
  const matchId = str.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (matchId && matchId[1]) return matchId[1];
  return '';
}

function extractNisFromPhotoName_(fileName) {
  const name = String(fileName || '');
  // Format baru aman: Foto_<safeNis>__<safeNama>.jpg
  const mNew = name.match(/^Foto_(.+?)__(.+)\.[a-z0-9]+$/i);
  if (mNew && mNew[1]) return mNew[1];
  // Kompatibilitas format lama: Foto_<safeNis>_<safeNama>.jpg
  const mOld = name.match(/^Foto_([^_]+)_/);
  return mOld ? mOld[1] : '';
}

function isPhotoFileForStudent_(fileName, safeNis, safeNama) {
  const name = String(fileName || '');
  if (name.indexOf('Foto_' + safeNis + '__') === 0) return true;
  const legacyExact = 'Foto_' + safeNis + '_' + safeNama + '.jpg';
  return name.toLowerCase() === legacyExact.toLowerCase();
}

// ==================== SIMPAN FOTO KE FOLDER SPREADSHEET & UPDATE FotoURL ====================
function getStudentFotoUrlInSheet_(sheet, studentId, nis) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return '';

  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const colNis = findHeaderIndex_(headers, ['nis', 'nisn', 'nis / nisn']) + 1;
  const colId = findHeaderIndex_(headers, ['id']) + 1;
  const colFoto = findHeaderIndex_(headers, ['fotourl', 'foto url', 'foto']) + 1;
  if (colFoto < 1) return '';

  const data = sheet.getRange(2, 1, lastRow - 1, sheet.getLastColumn()).getDisplayValues();
  let fallbackByNis = '';
  for (let i = 0; i < data.length; i++) {
    const rowId = colId > 0 ? String(data[i][colId - 1] || '').trim() : '';
    const rowNis = colNis > 0 ? String(data[i][colNis - 1] || '').trim() : '';
    if (studentId && rowId === studentId) {
      return String(data[i][colFoto - 1] || '').trim();
    }
    if (!fallbackByNis && nis && rowNis === nis) {
      fallbackByNis = String(data[i][colFoto - 1] || '').trim();
    }
  }
  return fallbackByNis;
}

function handleSaveStudentPhoto_(ctx, payload) {
  const certFolder = ctx.certFolder;
  const photoFolder = ctx.photoFolder;
  const studentSheet = ctx.studentSheet;
  const settingSheet = ctx.settingSheet;

  const studentId = String(payload.studentId || '').trim();
  const nis = String(payload.nis || '').trim();
  const nama = String(payload.nama || 'Peserta').trim();
  const photoBase64 = String(payload.photoBase64 || '').trim();

  if (photoBase64 && photoBase64.indexOf(';base64,') === -1) {
    return {
      status: 'error',
      message: 'Format data pas foto tidak valid (harus Data URL Base64 gambar).'
    };
  }

  const safeNis = sanitizePhotoNis_(nis) || sanitizePhotoNis_(studentId) || 'siswa';
  const safeNama = nama.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'Peserta';
  const filePrefix = 'Foto_' + safeNis + '__';

  // Hapus file foto lama berdasarkan oldFotoUrl / sheet (aman meski nama siswa pernah berubah)
  const oldFotoUrl = String(payload.oldFotoUrl || '').trim() || getStudentFotoUrlInSheet_(studentSheet, studentId, nis);
  const oldFileId = extractFileIdFromUrl_(oldFotoUrl);
  const allowedIds = [certFolder.getId(), photoFolder.getId()];

  if (oldFileId) {
    try {
      const oldFile = DriveApp.getFileById(oldFileId);
      const parents = oldFile.getParents();
      while (parents.hasNext()) {
        if (allowedIds.indexOf(parents.next().getId()) !== -1) {
          oldFile.setTrashed(true);
          break;
        }
      }
    } catch (e) {}
  }

  // Hapus file lama yang cocok di subfolder foto & folder utama (hindari scan ganda bila ID sama)
  const scanTargets = photoFolder.getId() === certFolder.getId()
    ? [photoFolder]
    : [photoFolder, certFolder];

  scanTargets.forEach(targetFolder => {
    const existingFiles = targetFolder.getFiles();
    while (existingFiles.hasNext()) {
      const f = existingFiles.next();
      if (!f.isTrashed() && isPhotoFileForStudent_(f.getName(), safeNis, safeNama)) {
        try {
          f.setTrashed(true);
        } catch (trashErr) {}
      }
    }
  });

  let fotoUrl = '';
  let fileId = '';
  let fileName = '';

  if (photoBase64) {
    fileName = filePrefix + safeNama + '.jpg';
    const blob = dataUrlToBlob_(photoBase64, fileName);
    const createdFile = photoFolder.createFile(blob);
    fileId = createdFile.getId();
    if (!fileId) {
      throw new Error('Gagal membuat file foto di folder "' + photoFolder.getName() + '".');
    }
    setFilePublicView_(createdFile);
    fotoUrl = 'https://lh3.googleusercontent.com/d/' + fileId + '=w400';
  }

  const sheetUpdated = updateStudentFotoUrlInSheet_(studentSheet, studentId, nis, fotoUrl);

  // Simpan referensi folder aktif langsung ke sheet Pengaturan di dalam spreadsheet
  upsertSettingRows_(settingSheet, {
    driveFolderId: certFolder.getId(),
    driveFolderName: certFolder.getName(),
    driveFolderUrl: certFolder.getUrl(),
    photoFolderId: photoFolder.getId(),
    photoFolderName: photoFolder.getName(),
    photoFolderUrl: photoFolder.getUrl()
  });

  return {
    status: 'success',
    codeVersion: 'v2-folder-foto',
    receivedPhotoLength: photoBase64.length,
    fileId: fileId,
    fileName: fileName,
    fotoUrl: fotoUrl,
    fileUrl: fotoUrl,
    folderUrl: certFolder.getUrl(),
    photoFolderId: photoFolder.getId(),
    photoFolderName: photoFolder.getName(),
    photoFolderUrl: photoFolder.getUrl(),
    spreadsheetUrl: ctx.ss.getUrl(),
    sheetUpdated: sheetUpdated
  };
}

function updateStudentFotoUrlInSheet_(sheet, studentId, nis, fotoUrl) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return false;

  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const colNis = findHeaderIndex_(headers, ['nis', 'nisn', 'nis / nisn']) + 1;
  const colId = findHeaderIndex_(headers, ['id']) + 1;
  const colFoto = findHeaderIndex_(headers, ['fotourl', 'foto url', 'foto']) + 1;

  if (colFoto < 1) return false;

  const data = sheet.getRange(2, 1, lastRow - 1, sheet.getLastColumn()).getDisplayValues();
  let targetRow = -1;
  let fallbackRowByNis = -1;

  for (let i = 0; i < data.length; i++) {
    const rowId = colId > 0 ? String(data[i][colId - 1] || '').trim() : '';
    const rowNis = colNis > 0 ? String(data[i][colNis - 1] || '').trim() : '';
    if (studentId && rowId === studentId) {
      targetRow = i + 2;
      break;
    }
    if (fallbackRowByNis === -1 && nis && rowNis === nis) {
      fallbackRowByNis = i + 2;
    }
  }

  const finalRow = targetRow !== -1 ? targetRow : fallbackRowByNis;
  if (finalRow === -1) return false;

  const cell = sheet.getRange(finalRow, colFoto);
  cell.setNumberFormat('@');
  cell.setValue(fotoUrl);
  return true;
}

// ==================== DETEKSI OTOMATIS FOLDER, SUBFOLDER, SPREADSHEET & SHEET ====================
// ==================== RESOLVER WORKSPACE: FOLDER MENGIKUTI LOKASI SPREADSHEET ====================
function getNonRootParentFolder_(fileId) {
  try {
    const file = DriveApp.getFileById(fileId);
    const rootId = DriveApp.getRootFolder().getId();
    const parents = file.getParents();
    while (parents.hasNext()) {
      const p = parents.next();
      if (!p.isTrashed() && p.getId() !== rootId) {
        return p;
      }
    }
  } catch (e) {}
  return null;
}

function normalizeFolderName_(str) {
  return String(str || '').toLowerCase().replace(/[\s_-]+/g, ' ').trim();
}

function findFolderByNameInParent_(parentFolder, targetName) {
  const normTarget = normalizeFolderName_(targetName);
  const folders = parentFolder.getFolders();
  let looseMatch = null;
  while (folders.hasNext()) {
    const f = folders.next();
    if (f.isTrashed()) continue;
    if (f.getName() === targetName) return f;
    if (!looseMatch && normalizeFolderName_(f.getName()) === normTarget) {
      looseMatch = f;
    }
  }
  return looseMatch;
}

function extractDriveFolderIdFromUrl_(url) {
  const str = String(url || '').trim();
  if (!str) return '';
  const matchFolders = str.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (matchFolders && matchFolders[1]) return matchFolders[1];
  const matchId = str.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (matchId && matchId[1]) return matchId[1];
  if (/^[a-zA-Z0-9_-]{15,}$/.test(str)) return str;
  return '';
}

function getWorkspaceContext_() {
  let ss = null;
  let certFolder = null;

  // 0. Prioritas tertinggi: jika TARGET_SPREADSHEET_ID diisi manual
  if (TARGET_SPREADSHEET_ID) {
    ss = SpreadsheetApp.openById(TARGET_SPREADSHEET_ID.trim());
    certFolder = getNonRootParentFolder_(ss.getId());
  }

  // 1. Jika skrip terpasang langsung di Google Spreadsheet (bound script)
  if (!ss) {
    try {
      const activeSs = SpreadsheetApp.getActiveSpreadsheet();
      if (activeSs) {
        ss = activeSs;
        certFolder = getNonRootParentFolder_(ss.getId());
      }
    } catch (e) {}
  }

  // 2. Jika skrip standalone: cari Database_EPKL_Pro & prioritaskan yang foldernya memuat "Foto Peserta PKL"
  if (!ss) {
    const globalFiles = DriveApp.getFilesByName(DB_SPREADSHEET_NAME);
    const normCertName = normalizeFolderName_(CERT_FOLDER_NAME);
    const normPhotoName = normalizeFolderName_(PHOTO_FOLDER_NAME);
    let bestFile = null;
    let bestParent = null;
    let bestScore = -1;

    while (globalFiles.hasNext()) {
      const file = globalFiles.next();
      if (file.isTrashed() || file.getMimeType() !== MimeType.GOOGLE_SHEETS) continue;
      const parent = getNonRootParentFolder_(file.getId());
      let score = 0;
      if (parent) {
        score = 1;
        if (normalizeFolderName_(parent.getName()) === normCertName) score = 2;
        if (
          normalizeFolderName_(parent.getName()) === normPhotoName ||
          findFolderByNameInParent_(parent, PHOTO_FOLDER_NAME)
        ) {
          score = 3;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestFile = file;
        bestParent = parent;
      }
    }

    if (bestFile) {
      ss = SpreadsheetApp.openById(bestFile.getId());
      certFolder = bestParent;
    }
  }

  // 3. Fallback: cari (prioritas yang sudah berisi Foto Peserta PKL / Spreadsheet) atau buat "sertifikat PKL"
  if (!certFolder) {
    certFolder = getOrCreateCertFolder_();
  }

  // 4. Pastikan spreadsheet berada di dalam certFolder
  if (!ss) {
    ss = getOrCreateDatabaseSpreadsheet_(certFolder);
  } else if (!getNonRootParentFolder_(ss.getId())) {
    try {
      DriveApp.getFileById(ss.getId()).moveTo(certFolder);
    } catch (e) {}
  }

  const studentSheet = getOrCreateStudentSheet_(ss);
  const settingSheet = getOrCreateSettingsSheet_(ss);
  const photoFolder = getOrCreatePhotoFolder_(certFolder, settingSheet);

  return {
    certFolder: certFolder,
    photoFolder: photoFolder,
    ss: ss,
    studentSheet: studentSheet,
    settingSheet: settingSheet
  };
}

function getOrCreateCertFolder_() {
  const folders = DriveApp.getFoldersByName(CERT_FOLDER_NAME);
  let bestFolder = null;
  let bestScore = -1;

  while (folders.hasNext()) {
    const folder = folders.next();
    if (folder.isTrashed()) continue;
    let score = 0;
    if (findFolderByNameInParent_(folder, PHOTO_FOLDER_NAME)) score += 2;
    const ssFiles = folder.getFilesByName(DB_SPREADSHEET_NAME);
    while (ssFiles.hasNext()) {
      const f = ssFiles.next();
      if (!f.isTrashed() && f.getMimeType() === MimeType.GOOGLE_SHEETS) {
        score += 1;
        break;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestFolder = folder;
    }
  }

  return bestFolder || DriveApp.createFolder(CERT_FOLDER_NAME);
}

function getOrCreatePhotoFolder_(certFolder, settingSheet) {
  // 0. Jika user mengunci ID folder foto secara manual di bagian atas Code.gs
  if (TARGET_PHOTO_FOLDER_ID) {
    let forced;
    try {
      forced = DriveApp.getFolderById(TARGET_PHOTO_FOLDER_ID.trim());
    } catch (e) {
      throw new Error(
        'Tidak bisa membuka folder foto ID "' + TARGET_PHOTO_FOLDER_ID +
        '". Pastikan ID benar dan akun Google yang men-deploy Web App memiliki akses Editor ke folder tersebut.'
      );
    }
    if (forced.isTrashed()) {
      throw new Error('TARGET_PHOTO_FOLDER_ID menunjuk ke folder yang berada di Sampah.');
    }
    return forced;
  }

  // 1. Jika Spreadsheet disimpan langsung di dalam folder "Foto Peserta PKL"
  if (normalizeFolderName_(certFolder.getName()) === normalizeFolderName_(PHOTO_FOLDER_NAME)) {
    return certFolder;
  }

  // 2. Cari subfolder "Foto Peserta PKL" tepat di dalam folder Spreadsheet (toleran huruf besar/spasi/_/-)
  const localMatch = findFolderByNameInParent_(certFolder, PHOTO_FOLDER_NAME);
  if (localMatch) {
    return localMatch;
  }

  // 3. Fallback: cek photoFolderId / photoFolderUrl di sheet Pengaturan bila masih valid
  if (settingSheet) {
    const cfg = readSettingsFromSheet_(settingSheet);
    const savedId = String(cfg.photoFolderId || '').trim() || extractDriveFolderIdFromUrl_(cfg.photoFolderUrl);
    if (savedId) {
      try {
        const f = DriveApp.getFolderById(savedId);
        if (!f.isTrashed()) {
          return f;
        }
      } catch (e) {}
    }
  }

  // 4. Jika benar-benar belum ada, buat subfolder "Foto Peserta PKL" tepat di folder Spreadsheet
  return certFolder.createFolder(PHOTO_FOLDER_NAME);
}

function getOrCreateDatabaseSpreadsheet_(folder) {
  // 1. Cari di dalam folder "sertifikat PKL"
  const folderFiles = folder.getFilesByName(DB_SPREADSHEET_NAME);
  while (folderFiles.hasNext()) {
    const file = folderFiles.next();
    if (!file.isTrashed() && file.getMimeType() === MimeType.GOOGLE_SHEETS) {
      return SpreadsheetApp.openById(file.getId());
    }
  }

  // 2. Jika belum dipindah ke folder, cari file Database_EPKL_Pro di seluruh Google Drive
  const globalFiles = DriveApp.getFilesByName(DB_SPREADSHEET_NAME);
  while (globalFiles.hasNext()) {
    const file = globalFiles.next();
    if (!file.isTrashed() && file.getMimeType() === MimeType.GOOGLE_SHEETS) {
      try {
        file.moveTo(folder);
      } catch (e) {}
      return SpreadsheetApp.openById(file.getId());
    }
  }

  // 3. Jika benar-benar belum ada, buat baru
  const ss = SpreadsheetApp.create(DB_SPREADSHEET_NAME);
  const ssFile = DriveApp.getFileById(ss.getId());
  ssFile.moveTo(folder);

  const defaultSheet = ss.getSheets()[0];
  defaultSheet.setName(SHEET_STUDENTS);
  ensureStudentHeaders_(defaultSheet);

  const settingSheet = ss.insertSheet(SHEET_SETTINGS);
  settingSheet.getRange(1, 1, 1, 2).setValues([['Key', 'Value']]).setFontWeight('bold');

  return ss;
}

function getOrCreateStudentSheet_(ss) {
  let sheet = ss.getSheetByName(SHEET_STUDENTS);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_STUDENTS);
  }

  ensureStudentHeaders_(sheet);
  return sheet;
}

function ensureSheetDimensions_(sheet, minRows, minCols) {
  const maxCols = sheet.getMaxColumns();
  if (maxCols < minCols) {
    sheet.insertColumnsAfter(maxCols, minCols - maxCols);
  }
  const maxRows = sheet.getMaxRows();
  if (maxRows < minRows) {
    sheet.insertRowsAfter(maxRows, minRows - maxRows);
  }
}

function ensureStudentHeaders_(sheet) {
  ensureSheetDimensions_(sheet, 2, STUDENT_HEADERS.length);

  const lastCol = sheet.getLastColumn();
  if (lastCol === 0) {
    sheet.getRange(1, 1, 1, STUDENT_HEADERS.length)
      .setValues([STUDENT_HEADERS])
      .setFontWeight('bold')
      .setBackground('#102a71')
      .setFontColor('#ffffff');
    sheet.setFrozenRows(1);
    return;
  }

  const existingHeaders = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(h => String(h || '').trim());
  const normalizedExisting = existingHeaders.map(h => normalizeHeader_(h));

  // Pastikan minimal kolom ID dan FotoURL tersedia di bagian kanan
  ['ID', 'FotoURL'].forEach(extraHeader => {
    if (normalizedExisting.indexOf(normalizeHeader_(extraHeader)) === -1) {
      const nextCol = sheet.getLastColumn() + 1;
      ensureSheetDimensions_(sheet, 2, nextCol);
      sheet.getRange(1, nextCol)
        .setValue(extraHeader)
        .setFontWeight('bold')
        .setBackground('#102a71')
        .setFontColor('#ffffff');
      normalizedExisting.push(normalizeHeader_(extraHeader));
    }
  });

  const allHeaders = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => String(h || '').trim());
  const firstEmptyRow = sheet.getLastRow() + 1;
  if (firstEmptyRow <= sheet.getMaxRows()) {
    const emptyRowCount = sheet.getMaxRows() - firstEmptyRow + 1;
    const colNis = findHeaderIndex_(allHeaders, ['nis', 'nisn', 'nis / nisn']);
    const colTglLahir = findHeaderIndex_(allHeaders, ['tgl lahir', 'tgl. lahir', 'tgl_lahir', 'tgllahir', 'tanggal lahir', 'tanggal_lahir']);
    if (colNis !== -1) {
      sheet.getRange(firstEmptyRow, colNis + 1, emptyRowCount, 1).setNumberFormat('@');
    }
    if (colTglLahir !== -1) {
      sheet.getRange(firstEmptyRow, colTglLahir + 1, emptyRowCount, 1).setNumberFormat('@');
    }
  }
}

function getOrCreateSettingsSheet_(ss) {
  let sheet = ss.getSheetByName(SHEET_SETTINGS);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_SETTINGS);
  }
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, 2).setValues([['Key', 'Value']]).setFontWeight('bold');
  }
  return sheet;
}

function normalizeHeader_(str) {
  return String(str || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function findHeaderIndex_(headers, candidates) {
  const normHeaders = headers.map(h => normalizeHeader_(h));
  for (let i = 0; i < candidates.length; i++) {
    const idx = normHeaders.indexOf(normalizeHeader_(candidates[i]));
    if (idx !== -1) return idx;
  }
  return -1;
}

// ==================== BACA DATA PESERTA (TOLERAN NAMA KOLOM & SUBFOLDER FOTO) ====================
function readStudentsFromSheet_(sheet, certFolder, photoFolder) {
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol < 2) return [];

  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(h => String(h || '').trim());
  const range = sheet.getRange(2, 1, lastRow - 1, lastCol);
  const rows = range.getValues();
  const displayRows = range.getDisplayValues();

  const colNo = findHeaderIndex_(headers, ['no', 'nomor']);
  const colNis = findHeaderIndex_(headers, ['nis', 'nisn', 'nis / nisn']);
  const colNama = findHeaderIndex_(headers, ['nama', 'nama siswa', 'nama peserta', 'nama lengkap']);
  const colJurusan = findHeaderIndex_(headers, ['jurusan', 'kompetensi keahlian', 'program keahlian']);
  const colPerusahaan = findHeaderIndex_(headers, ['nama perusahaan', 'perusahaan', 'tempat pkl', 'dudi', 'instansi']);
  const colTglLahir = findHeaderIndex_(headers, ['tgl lahir', 'tgl. lahir', 'tgl_lahir', 'tgllahir', 'tanggal lahir', 'tanggal_lahir']);
  const colTempatLahir = findHeaderIndex_(headers, ['tempat lahir']);

  const colDisiplin = findHeaderIndex_(headers, ['disiplin kerja', 'disiplin']);
  const colMotivasi = findHeaderIndex_(headers, ['kemajuan dan motifasi kerja', 'kemajuan dan motivasi kerja', 'motivasi']);
  const colKualitas = findHeaderIndex_(headers, ['kualitas kerja', 'kualitas']);
  const colInisiatif = findHeaderIndex_(headers, ['inisatif kerja dan keaktifan kerja', 'inisiatif kerja dan keaktifan kerja', 'inisiatif']);
  const colPerilaku = findHeaderIndex_(headers, ['prilaku', 'perilaku']);
  const colRataInd = findHeaderIndex_(headers, ['rata-rata industri', 'rata rata industri']);

  const colSistematika = findHeaderIndex_(headers, ['sistematika penulisan laporan', 'sistematika']);
  const colBahasa = findHeaderIndex_(headers, ['penggunaan bahasa indonesia', 'bahasa']);
  const colLampiran = findHeaderIndex_(headers, ['kelengkapan lampuran', 'kelengkapan lampiran', 'lampiran']);
  const colKerapihan = findHeaderIndex_(headers, ['ditik dan jilid rapih', 'diketik dan jilid rapi', 'kerapihan']);
  const colRataLap = findHeaderIndex_(headers, ['rata-rata laporan', 'rata rata laporan']);

  const colSikap = findHeaderIndex_(headers, ['sikap']);
  const colTeori = findHeaderIndex_(headers, ['teori']);
  const colPraktik = findHeaderIndex_(headers, ['praktik', 'praktek']);
  const colPendapat = findHeaderIndex_(headers, ['kemampuan mengemukankan pendapat', 'kemampuan mengemukakan pendapat', 'pendapat']);
  const colRataSid = findHeaderIndex_(headers, ['rata-rata sidang', 'rata rata sidang']);

  const colNilaiAkhir = findHeaderIndex_(headers, ['nilai akhir']);
  const colHasil = findHeaderIndex_(headers, ['hasil', 'predikat', 'keterangan']);
  const colId = findHeaderIndex_(headers, ['id']);
  const colFoto = findHeaderIndex_(headers, ['fotourl', 'foto url', 'foto']);

  // Pindai folder utama lebih dulu (foto lama), lalu subfolder "Foto Peserta PKL" (prioritas utama)
  // Pindai folder utama lebih dulu (foto lama), lalu subfolder "Foto Peserta PKL" (prioritas utama)
  const drivePhotoMap = {};
  const resolvedPhotoFolder = photoFolder || getOrCreatePhotoFolder_(certFolder);
  const scanFolders = resolvedPhotoFolder.getId() === certFolder.getId()
    ? [resolvedPhotoFolder]
    : [certFolder, resolvedPhotoFolder];
  scanFolders.forEach(targetFolder => {
    const files = targetFolder.getFiles();
    while (files.hasNext()) {
      const f = files.next();
      if (!f.isTrashed() && f.getName().indexOf('Foto_') === 0) {
        const extractedNis = extractNisFromPhotoName_(f.getName());
        if (extractedNis) {
          drivePhotoMap[extractedNis] = 'https://lh3.googleusercontent.com/d/' + f.getId() + '=w400';
        }
      }
    }
  });

  const getCell = (row, idx) => (idx >= 0 && idx < row.length) ? row[idx] : '';
  const getNum = (row, idx) => {
    const raw = getCell(row, idx);
    const val = typeof raw === 'string'
      ? parseFloat(raw.trim().replace(',', '.'))
      : parseFloat(raw);
    return isNaN(val) ? 0 : val;
  };

  const list = [];
  rows.forEach((r, i) => {
    const dRow = displayRows[i] || [];
    const nis = String(getCell(dRow, colNis !== -1 ? colNis : 1) || '').trim();
    const nama = String(getCell(r, colNama !== -1 ? colNama : 2) || '').trim();
    if (!nis && !nama) return;

    const tglLahirVal = String(getCell(dRow, colTglLahir) || '').trim();

    const idVal = (colId !== -1 && getCell(r, colId)) ? String(getCell(r, colId)).trim() : ('std_' + (nis || (i + 1)));
    let fotoUrlVal = (colFoto !== -1 && getCell(r, colFoto)) ? String(getCell(r, colFoto)).trim() : '';

    const keyNis = sanitizePhotoNis_(nis);
    if (!fotoUrlVal && keyNis && drivePhotoMap[keyNis]) {
      fotoUrlVal = drivePhotoMap[keyNis];
    }

    list.push({
      no: Number(getCell(r, colNo)) || (i + 1),
      id: idVal,
      nis: nis,
      nama: nama,
      jurusan: String(getCell(r, colJurusan) || '').trim(),
      perusahaan: String(getCell(r, colPerusahaan) || '').trim(),
      tglLahir: tglLahirVal,
      tempatLahir: String(getCell(r, colTempatLahir) || '').trim(),
      disiplin: getNum(r, colDisiplin),
      motivasi: getNum(r, colMotivasi),
      kualitas: getNum(r, colKualitas),
      inisiatif: getNum(r, colInisiatif),
      perilaku: getNum(r, colPerilaku),
      rataIndustri: getNum(r, colRataInd),
      sistematika: getNum(r, colSistematika),
      bahasa: getNum(r, colBahasa),
      lampiran: getNum(r, colLampiran),
      kerapihan: getNum(r, colKerapihan),
      rataLaporan: getNum(r, colRataLap),
      sikap: getNum(r, colSikap),
      teori: getNum(r, colTeori),
      praktik: getNum(r, colPraktik),
      pendapat: getNum(r, colPendapat),
      rataSidang: getNum(r, colRataSid),
      nilaiAkhir: getNum(r, colNilaiAkhir),
      hasil: String(getCell(r, colHasil) || '').trim(),
      fotoUrl: fotoUrlVal
    });
  });

  return list;
}

function studentToSheetRow_(s, rowNo, sId, sNis, resolvedFotoUrl) {
  return [
    rowNo,
    sNis,
    String(s.nama || '').trim(),
    String(s.jurusan || '').trim(),
    String(s.perusahaan || '').trim(),
    String(s.tglLahir || '').trim(),
    String(s.tempatLahir || '').trim(),
    Number(s.disiplin) || 0,
    Number(s.motivasi) || 0,
    Number(s.kualitas) || 0,
    Number(s.inisiatif) || 0,
    Number(s.perilaku) || 0,
    Number(s.rataIndustri) || 0,
    Number(s.sistematika) || 0,
    Number(s.bahasa) || 0,
    Number(s.lampiran) || 0,
    Number(s.kerapihan) || 0,
    Number(s.rataLaporan) || 0,
    Number(s.sikap) || 0,
    Number(s.teori) || 0,
    Number(s.praktik) || 0,
    Number(s.pendapat) || 0,
    Number(s.rataSidang) || 0,
    Number(s.nilaiAkhir) || 0,
    String(s.hasil || '').trim(),
    sId,
    resolvedFotoUrl
  ];
}

function upsertStudentsInSheet_(sheet, incomingStudents) {
  if (!Array.isArray(incomingStudents)) {
    throw new Error('Format data peserta tidak valid.');
  }

  const validList = incomingStudents.filter(item => item && typeof item === 'object');
  if (validList.length === 0) {
    return { updatedCount: 0, appendedCount: 0, totalRows: Math.max(sheet.getLastRow() - 1, 0) };
  }

  ensureStudentHeaders_(sheet);

  const lastRow = sheet.getLastRow();
  const lastCol = Math.max(sheet.getLastColumn(), STUDENT_HEADERS.length);

  if (lastRow < 2) {
    ensureSheetDimensions_(sheet, 2, STUDENT_HEADERS.length);
    sheet.getRange(1, 1, 1, STUDENT_HEADERS.length)
      .setValues([STUDENT_HEADERS])
      .setFontWeight('bold')
      .setBackground('#102a71')
      .setFontColor('#ffffff');
  }

  const rowById = {};
  const rowByNis = {};
  const existingFotoByRow = {};

  if (lastRow >= 2) {
    const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(h => String(h || '').trim());
    const colId = findHeaderIndex_(headers, ['id']);
    const colNis = findHeaderIndex_(headers, ['nis', 'nisn', 'nis / nisn']);
    const colFoto = findHeaderIndex_(headers, ['fotourl', 'foto url', 'foto']);
    const existingData = sheet.getRange(2, 1, lastRow - 1, lastCol).getDisplayValues();

    for (let i = 0; i < existingData.length; i++) {
      const rowNum = i + 2;
      const rId = colId !== -1 ? String(existingData[i][colId] || '').trim() : '';
      const rNis = colNis !== -1 ? String(existingData[i][colNis] || '').trim() : '';
      const rFoto = colFoto !== -1 ? String(existingData[i][colFoto] || '').trim() : '';
      existingFotoByRow[rowNum] = rFoto;
      if (rId) rowById[rId] = rowNum;
      if (rNis && !rowByNis[rNis]) rowByNis[rNis] = rowNum;
    }
  }

  let updatedCount = 0;
  const rowsToAppend = [];
  const pendingIdxById = {};
  const pendingIdxByNis = {};

  validList.forEach((s, idx) => {
    const sId = String(s.id || ('std_' + Date.now() + '_' + idx)).trim();
    const sNis = String(s.nis || '').trim();
    const existingRowNum = (sId && rowById[sId]) ? rowById[sId] : ((sNis && rowByNis[sNis]) ? rowByNis[sNis] : -1);

    const hasExplicitFotoField =
      Object.prototype.hasOwnProperty.call(s, 'fotoUrl') ||
      Object.prototype.hasOwnProperty.call(s, 'FotoURL');
    const incomingFotoUrl = hasExplicitFotoField
      ? String(s.fotoUrl !== undefined ? s.fotoUrl : (s.FotoURL !== undefined ? s.FotoURL : '')).trim()
      : '';

    if (existingRowNum !== -1) {
      const resolvedFotoUrl = hasExplicitFotoField
        ? (incomingFotoUrl || (s._allowClearFoto ? '' : String(existingFotoByRow[existingRowNum] || '')))
        : String(existingFotoByRow[existingRowNum] || '');
      const rowValues = studentToSheetRow_(s, existingRowNum - 1, sId, sNis, resolvedFotoUrl);
      sheet.getRange(existingRowNum, 2).setNumberFormat('@');
      sheet.getRange(existingRowNum, 6).setNumberFormat('@');
      sheet.getRange(existingRowNum, 26, 1, 2).setNumberFormat('@');
      sheet.getRange(existingRowNum, 1, 1, STUDENT_HEADERS.length).setValues([rowValues]);
      existingFotoByRow[existingRowNum] = resolvedFotoUrl;
      if (sId) rowById[sId] = existingRowNum;
      if (sNis) rowByNis[sNis] = existingRowNum;
      updatedCount++;
      return;
    }

    const pendingIdx = (sId && pendingIdxById[sId] !== undefined)
      ? pendingIdxById[sId]
      : ((sNis && pendingIdxByNis[sNis] !== undefined) ? pendingIdxByNis[sNis] : -1);

    if (pendingIdx !== -1) {
      const prevRow = rowsToAppend[pendingIdx];
      const resolvedFotoUrl = hasExplicitFotoField ? incomingFotoUrl : String(prevRow[26] || '');
      rowsToAppend[pendingIdx] = studentToSheetRow_(s, prevRow[0], sId, sNis, resolvedFotoUrl);
      return;
    }

    const nextNo = Math.max(sheet.getLastRow() - 1, 0) + rowsToAppend.length + 1;
    const resolvedFotoUrl = hasExplicitFotoField ? incomingFotoUrl : '';
    const newIndex = rowsToAppend.length;
    rowsToAppend.push(studentToSheetRow_(s, nextNo, sId, sNis, resolvedFotoUrl));
    if (sId) pendingIdxById[sId] = newIndex;
    if (sNis) pendingIdxByNis[sNis] = newIndex;
  });

  if (rowsToAppend.length > 0) {
    const startRow = Math.max(sheet.getLastRow() + 1, 2);
    ensureSheetDimensions_(sheet, startRow + rowsToAppend.length - 1, STUDENT_HEADERS.length);
    sheet.getRange(startRow, 2, rowsToAppend.length, 1).setNumberFormat('@');
    sheet.getRange(startRow, 6, rowsToAppend.length, 1).setNumberFormat('@');
    sheet.getRange(startRow, 26, rowsToAppend.length, 2).setNumberFormat('@');
    sheet.getRange(startRow, 1, rowsToAppend.length, STUDENT_HEADERS.length).setValues(rowsToAppend);
  }

  return {
    updatedCount: updatedCount,
    appendedCount: rowsToAppend.length,
    totalRows: Math.max(sheet.getLastRow() - 1, 0)
  };
}

function deleteStudentInSheet_(sheet, studentId, nis) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return false;

  const lastCol = sheet.getLastColumn();
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(h => String(h || '').trim());
  const colId = findHeaderIndex_(headers, ['id']);
  const colNis = findHeaderIndex_(headers, ['nis', 'nisn', 'nis / nisn']);
  const data = sheet.getRange(2, 1, lastRow - 1, lastCol).getDisplayValues();

  const targetId = String(studentId || '').trim();
  const targetNis = String(nis || '').trim();
  let targetRow = -1;
  let fallbackRow = -1;

  for (let i = 0; i < data.length; i++) {
    const rId = colId !== -1 ? String(data[i][colId] || '').trim() : '';
    const rNis = colNis !== -1 ? String(data[i][colNis] || '').trim() : '';
    if (targetId && rId === targetId) {
      targetRow = i + 2;
      break;
    }
    if (fallbackRow === -1 && targetNis && rNis === targetNis) {
      fallbackRow = i + 2;
    }
  }

  const finalRow = targetRow !== -1 ? targetRow : fallbackRow;
  if (finalRow === -1) return false;

  sheet.deleteRow(finalRow);

  const newLastRow = sheet.getLastRow();
  if (newLastRow >= 2) {
    const numbers = [];
    for (let i = 1; i <= newLastRow - 1; i++) {
      numbers.push([i]);
    }
    sheet.getRange(2, 1, numbers.length, 1).setValues(numbers);
  }
  return true;
}

function writeStudentsToSheet_(sheet, students, options) {
  const allowEmpty = Boolean(options && options.allowEmpty);
  if (!Array.isArray(students)) {
    throw new Error('Format data peserta tidak valid.');
  }

  ensureStudentHeaders_(sheet);

  const existingFotoById = {};
  const existingFotoByNis = {};
  const lastRow = sheet.getLastRow();
  const oldLastCol = Math.max(sheet.getLastColumn(), STUDENT_HEADERS.length);

  if (students.length === 0) {
    if (!allowEmpty && lastRow >= 2) {
      throw new Error('Sinkronisasi dibatalkan otomatis agar seluruh data peserta tidak terhapus (data terkirim kosong).');
    }
    if (allowEmpty && lastRow >= 2) {
      sheet.getRange(2, 1, lastRow - 1, oldLastCol).clearContent();
    }
    return;
  }

  if (lastRow >= 2) {
    const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => String(h || '').trim());
    const colNis = findHeaderIndex_(headers, ['nis', 'nisn', 'nis / nisn']);
    const colId = findHeaderIndex_(headers, ['id']);
    const colFoto = findHeaderIndex_(headers, ['fotourl', 'foto url', 'foto']);
    if (colFoto !== -1) {
      const oldData = sheet.getRange(2, 1, lastRow - 1, sheet.getLastColumn()).getDisplayValues();
      oldData.forEach(r => {
        const fUrl = String(r[colFoto] || '').trim();
        if (!fUrl) return;
        if (colId !== -1 && r[colId]) existingFotoById[String(r[colId]).trim()] = fUrl;
        if (colNis !== -1 && r[colNis]) existingFotoByNis[String(r[colNis]).trim()] = fUrl;
      });
    }
  }

  ensureSheetDimensions_(sheet, students.length + 1, STUDENT_HEADERS.length);

  sheet.getRange(1, 1, 1, STUDENT_HEADERS.length)
    .setValues([STUDENT_HEADERS])
    .setFontWeight('bold')
    .setBackground('#102a71')
    .setFontColor('#ffffff');

  const rows = students.map((s, idx) => {
    const sId = String(s.id || ('std_' + (idx + 1))).trim();
    const sNis = String(s.nis || '').trim();

    // Hormati nilai fotoUrl='' jika dikirim eksplisit dari aplikasi (mis. saat foto dihapus),
    // namun tetap pertahankan foto lama jika data impor tidak memuat properti fotoUrl sama sekali.
    const hasExplicitFotoField = Object.prototype.hasOwnProperty.call(s, 'fotoUrl') || Object.prototype.hasOwnProperty.call(s, 'FotoURL');
    const incomingFotoUrl = hasExplicitFotoField
      ? String(s.fotoUrl !== undefined ? s.fotoUrl : (s.FotoURL !== undefined ? s.FotoURL : '')).trim()
      : '';
    const resolvedFotoUrl = hasExplicitFotoField
      ? incomingFotoUrl
      : String(existingFotoById[sId] || existingFotoByNis[sNis] || '').trim();

    return [
      idx + 1,
      sNis,
      String(s.nama || '').trim(),
      String(s.jurusan || '').trim(),
      String(s.perusahaan || '').trim(),
      String(s.tglLahir || '').trim(),
      String(s.tempatLahir || '').trim(),
      Number(s.disiplin) || 0,
      Number(s.motivasi) || 0,
      Number(s.kualitas) || 0,
      Number(s.inisiatif) || 0,
      Number(s.perilaku) || 0,
      Number(s.rataIndustri) || 0,
      Number(s.sistematika) || 0,
      Number(s.bahasa) || 0,
      Number(s.lampiran) || 0,
      Number(s.kerapihan) || 0,
      Number(s.rataLaporan) || 0,
      Number(s.sikap) || 0,
      Number(s.teori) || 0,
      Number(s.praktik) || 0,
      Number(s.pendapat) || 0,
      Number(s.rataSidang) || 0,
      Number(s.nilaiAkhir) || 0,
      String(s.hasil || '').trim(),
      sId,
      resolvedFotoUrl
    ];
  });

  sheet.getRange(2, 2, rows.length, 1).setNumberFormat('@');
  sheet.getRange(2, 6, rows.length, 1).setNumberFormat('@');
  sheet.getRange(2, 26, rows.length, 2).setNumberFormat('@');

  sheet.getRange(2, 1, rows.length, STUDENT_HEADERS.length).setValues(rows);

  // Bersihkan sisa baris lama HANYA SETELAH data baru sukses tertulis
  const newLastRow = rows.length + 1;
  if (lastRow > newLastRow) {
    sheet.getRange(newLastRow + 1, 1, lastRow - newLastRow, oldLastCol).clearContent();
  }

  const firstEmptyRow = rows.length + 2;
  if (firstEmptyRow <= sheet.getMaxRows()) {
    const emptyRowCount = sheet.getMaxRows() - firstEmptyRow + 1;
    sheet.getRange(firstEmptyRow, 2, emptyRowCount, 1).setNumberFormat('@');
    sheet.getRange(firstEmptyRow, 6, emptyRowCount, 1).setNumberFormat('@');
  }
}

function readSettingsFromSheet_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return {};

  const rows = sheet.getRange(2, 1, lastRow - 1, 2).getDisplayValues();
  const obj = {};
  rows.forEach(r => {
    const key = String(r[0] || '').trim();
    if (!key) return;
    let val = String(r[1] !== undefined && r[1] !== null ? r[1] : '');
    if (val === 'true') val = true;
    else if (val === 'false') val = false;
    obj[key] = val;
  });
  return obj;
}

function upsertSettingRows_(sheet, updates) {
  const keys = Object.keys(updates);
  if (keys.length === 0) return;

  const lastRow = sheet.getLastRow();
  const existingMap = {};
  if (lastRow >= 2) {
    const existingKeys = sheet.getRange(2, 1, lastRow - 1, 1).getDisplayValues();
    for (let i = 0; i < existingKeys.length; i++) {
      const k = String(existingKeys[i][0] || '').trim();
      if (k) existingMap[k] = i + 2;
    }
  }

  const newRows = [];
  keys.forEach(k => {
    const val = updates[k] !== undefined && updates[k] !== null ? String(updates[k]) : '';
    if (existingMap[k]) {
      const cell = sheet.getRange(existingMap[k], 2);
      cell.setNumberFormat('@');
      cell.setValue(val);
    } else {
      newRows.push([k, val]);
    }
  });

  if (newRows.length > 0) {
    const startRow = sheet.getLastRow() + 1;
    const range = sheet.getRange(startRow, 1, newRows.length, 2);
    range.setNumberFormat('@');
    range.setValues(newRows);
  }
}

function writeSettingsToSheet_(sheet, settingsObj, folder, photoFolder) {
  const data = Object.assign({}, settingsObj, {
    driveFolderId: folder.getId(),
    driveFolderName: folder.getName(),
    driveFolderUrl: folder.getUrl(),
    photoFolderId: photoFolder ? photoFolder.getId() : '',
    photoFolderName: photoFolder ? photoFolder.getName() : PHOTO_FOLDER_NAME,
    photoFolderUrl: photoFolder ? photoFolder.getUrl() : ''
  });

  const rows = Object.keys(data).map(k => [k, data[k] !== undefined && data[k] !== null ? String(data[k]) : '']);
  const lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    sheet.getRange(2, 1, lastRow - 1, 2).clearContent();
  }
  if (rows.length > 0) {
    sheet.getRange(2, 1, rows.length, 2).setNumberFormat('@');
    sheet.getRange(2, 1, rows.length, 2).setValues(rows);
  }
}

function readAssetsFromFolder_(folder) {
  const result = {};
  Object.keys(ASSET_FILE_MAP).forEach(assetKey => {
    result[assetKey] = '';
    const fileName = ASSET_FILE_MAP[assetKey];
    const files = folder.getFilesByName(fileName);
    while (files.hasNext()) {
      const f = files.next();
      if (!f.isTrashed()) {
        const blob = f.getBlob();
        const mime = blob.getContentType() || 'image/png';
        result[assetKey] = 'data:' + mime + ';base64,' + Utilities.base64Encode(blob.getBytes());
        break;
      }
    }
  });
  return result;
}

function dataUrlToBlob_(dataUrl, fileName) {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('Data URL gambar tidak lengkap.');
  }
  const meta = dataUrl.substring(0, commaIdx);
  const base64Data = dataUrl.substring(commaIdx + 1).trim();
  if (!base64Data) {
    throw new Error('Isi Base64 gambar kosong.');
  }
  const mimeMatch = meta.match(/data:([^;]+);base64/i);
  const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const bytes = Utilities.base64Decode(base64Data);
  return Utilities.newBlob(bytes, mimeType, fileName);
}

function removeFilesByNameInFolder_(folder, fileName) {
  const files = folder.getFilesByName(fileName);
  while (files.hasNext()) {
    const f = files.next();
    if (!f.isTrashed()) {
      f.setTrashed(true);
    }
  }
}

function setFilePublicView_(file) {
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (e) {}
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// Jalankan fungsi ini di editor Apps Script untuk mengecek lokasi pasti Spreadsheet & Folder Foto Peserta PKL
function cekLokasiFolderFoto() {
  const ctx = getWorkspaceContext_();
  let jumlahFile = 0;
  const files = ctx.photoFolder.getFiles();
  while (files.hasNext()) {
    if (!files.next().isTrashed()) jumlahFile++;
  }
  Logger.log('Spreadsheet       : ' + ctx.ss.getName() + ' | ID: ' + ctx.ss.getId());
  Logger.log('URL Spreadsheet   : ' + ctx.ss.getUrl());
  Logger.log('Folder Induk      : ' + ctx.certFolder.getName() + ' | ID: ' + ctx.certFolder.getId());
  Logger.log('URL Folder Induk  : ' + ctx.certFolder.getUrl());
  Logger.log('Folder Foto Aktif : ' + ctx.photoFolder.getName() + ' | ID: ' + ctx.photoFolder.getId());
  Logger.log('URL Folder Foto   : ' + ctx.photoFolder.getUrl());
  Logger.log('Jumlah File Foto  : ' + jumlahFile);
}