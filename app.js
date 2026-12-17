// =========================================================================
// E-PKL PRO — APLIKASI UTAMA (KONEKSI OTOMATIS CLOUD, DRIVE, PDF & CETAK A4)
// =========================================================================

// [WAJIB DIISI 1x] Ganti dengan URL Web App Google Apps Script (/exec) Anda agar langsung terhubung otomatis di semua perangkat:
const DEFAULT_GAS_WEB_APP_URL = 'https://script.google.com/macros/s/AKfycbznz_9ss56SHr-S0H8n5M-v7GMEwxGPxj5__WTo_pqbfIzdqjVd8_23lUWh4HCUTlHW/exec';

const STORAGE_KEYS = {
  STUDENTS: 'epkl_pro_students_v3',
  SETTINGS: 'epkl_pro_settings_v3',
  GAS_URL: 'epkl_pro_gas_url_v3',
  AUTH: 'epkl_pro_admin_auth_v3',
  DRAFT: 'epkl_pro_student_draft_v3'
};

// Logo Tut Wuri Handayani bawaan (SVG Data URI bebas CORS untuk ekspor PDF A4 tajam)
const DEFAULT_TUTWURI_SVG = 'data:image/svg+xml;utf8,' + encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">
  <polygon points="100,10 182,58 182,142 100,190 18,142 18,58" fill="#102a71" stroke="#d97706" stroke-width="6"/>
  <polygon points="100,22 171,64 171,136 100,178 29,136 29,64" fill="none" stroke="#ffffff" stroke-width="2.5"/>
  <circle cx="100" cy="96" r="42" fill="#ffffff"/>
  <path d="M100 58 L112 85 L140 88 L118 106 L125 134 L100 118 L75 134 L82 106 L60 88 L88 85 Z" fill="#d97706"/>
  <path d="M68 126 Q100 146 132 126" fill="none" stroke="#102a71" stroke-width="5" stroke-linecap="round"/>
  <text x="100" y="160" text-anchor="middle" fill="#ffffff" font-family="Arial, sans-serif" font-size="11" font-weight="bold">TUT WURI HANDAYANI</text>
</svg>
`);

const DEFAULT_NARASI = 'Siswa {sekolah}, Garut, Kompetensi Keahlian {jurusan}, telah melaksanakan Praktik Kerja Lapangan (PKL) di {perusahaan} terhitung mulai tanggal {tgl_mulai} sampai dengan {tgl_selesai} dengan hasil :';

const DEFAULT_SETTINGS = {
  instansi: 'YAYASAN PENDIDIKAN KEJURUAN SANTANA HARIS',
  schoolName: 'SMK SANTANA 2 CIBATU',
  schoolAddress: 'Jl. Siliwangi No. 92, Desa Keresek, Kecamatan Cibatu Kabupaten Garut',
  certPrefix: '421.5',
  appUrl: '',
  tglMulai: '2026-06-01',
  tglSelesai: '2026-11-20',
  certNarasi: DEFAULT_NARASI,
  showTutwuri: true,
  tutwuriBase64: DEFAULT_TUTWURI_SVG,
  logoBase64: '',
  capBase64: '',
  capSize: 115,
  ttdKepsekBase64: '',
  ttdSigner2Base64: '',
  ttdHeight: 54,
  cityDate: 'Garut, 01 Desember 2026',
  kepsekName: 'Dedi Mulyana, S.Pd.I',
  kepsekNip: 'NUPTK. 9540754656110032',
  signer2Role: 'Ketua Pokja PKL',
  signer2Name: 'Yani Mulyani, S.Pt',
  signer2Nip: 'NUPTK. 0453751652300032',
  weightIndustri: 50,
  weightLaporan: 25,
  weightSidang: 25,
  minSangatBaik: 90,
  minBaik: 80,
  minCukup: 70,
  adminPassword: 'admin123',
  driveFolderId: '',
  driveFolderName: 'sertifikat PKL',
  driveFolderUrl: '',
  photoFolderId: '1M_eU9qZEGgbVyk8FmhzexiJP2h-2Ky_t',
  photoFolderName: 'Foto Peserta PKL',
  photoFolderUrl: 'https://drive.google.com/drive/folders/1M_eU9qZEGgbVyk8FmhzexiJP2h-2Ky_t'
};

// State Global Aplikasi
let students = [];
let settings = Object.assign({}, DEFAULT_SETTINGS);
let currentCertStudentId = null;
let chartPredikatInstance = null;
let chartJurusanInstance = null;
let autoSaveTimer = null;
let isPortalMode = false;

// State Kanvas Tanda Tangan
let activeSigTarget = 'kepsek';
let sigCanvas = null;
let sigCtx = null;
let isDrawingSig = false;

// State Pas Foto Peserta PKL (3x4 cm)
// State Sinkronisasi & Pas Foto Peserta PKL (3x4 cm)
let hasLoadedFromCloud = false;
let allowEmptyCloudSync = false;
const studentPhotoBase64Cache = {};
const pendingPhotoIds = new Set();       // antrean upload/ganti foto baru
const pendingPhotoDeleteIds = new Set(); // antrean hapus foto
let modalPendingPhotoBase64 = null;      // null = tidak berubah, '' = dihapus, 'data:image/...' = foto baru
let quickPhotoTargetStudentId = null;

// ==================== INISIALISASI APLIKASI ====================
document.addEventListener('DOMContentLoaded', async () => {
  loadLocalState();
  injectGasUrlConfigCard();
  initSignatureCanvas();
  populateSettingsForm();
  applySchoolBranding();

  // Cek apakah dibuka dari pemindaian QR Code siswa (?verify=... atau ?nis=...)
  const urlParams = new URLSearchParams(window.location.search);
  const verifyParam = urlParams.get('verify') || urlParams.get('nis') || urlParams.get('id');

  // Sinkronisasi awal otomatis dari Cloud & folder "sertifikat PKL"
  if (validateGasUrl(getGasWebAppUrl()).valid) {
    await pullFromGoogleSheets(false);
  } else if (students.length === 0) {
    seedSampleStudentIfEmpty();
  }

  if (verifyParam) {
    activateStudentPortalMode(verifyParam);
  } else {
    checkAdminAuthState();
    refreshAllViews();
  }

  if (window.lucide) {
    lucide.createIcons();
  }

  window.addEventListener('resize', () => {
    scaleCertificatePreview();
  });
});

function loadLocalState() {
  try {
    const savedStudents = localStorage.getItem(STORAGE_KEYS.STUDENTS);
    if (savedStudents) {
      students = JSON.parse(savedStudents);
    }
  } catch (e) {
    students = [];
  }

  try {
    const savedSettings = localStorage.getItem(STORAGE_KEYS.SETTINGS);
    if (savedSettings) {
      settings = Object.assign({}, DEFAULT_SETTINGS, JSON.parse(savedSettings));
    }
  } catch (e) {
    settings = Object.assign({}, DEFAULT_SETTINGS);
  }

  if (!settings.tutwuriBase64) {
    settings.tutwuriBase64 = DEFAULT_TUTWURI_SVG;
  }

  // Simpan parameter ?gas=... jika dibagikan lewat tautan QR
  const urlParams = new URLSearchParams(window.location.search);
  const gasParam = urlParams.get('gas');
  if (gasParam) {
    localStorage.setItem(STORAGE_KEYS.GAS_URL, gasParam.trim());
  }
}

function saveLocalState() {
  try {
    localStorage.setItem(STORAGE_KEYS.STUDENTS, JSON.stringify(students));
  } catch (e) {
    console.warn('Gagal menyimpan data peserta ke penyimpanan lokal:', e);
  }
  try {
    localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
  } catch (e) {
    console.warn('Pengaturan/aset gambar terlalu besar untuk penyimpanan lokal, mengandalkan Google Drive.', e);
  }
}

function getGasWebAppUrl() {
  const embeddedUrl = (DEFAULT_GAS_WEB_APP_URL || '').trim();
  if (validateGasUrl(embeddedUrl).valid) {
    return embeddedUrl;
  }
  return (localStorage.getItem(STORAGE_KEYS.GAS_URL) || '').trim();
}

function seedSampleStudentIfEmpty() {
  const sample = calculateStudentMetrics({
    id: 'std_demo_1',
    nis: '242510002',
    nama: 'Agung Ali Purnama',
    jurusan: 'Rekayasa Perangkat Lunak',
    perusahaan: 'Kantor BLK Darul Muminin',
    tempatLahir: 'Garut',
    tglLahir: '2008-01-13',
    disiplin: 92,
    motivasi: 90,
    kualitas: 91,
    inisiatif: 89,
    perilaku: 93,
    sistematika: 88,
    bahasa: 90,
    lampiran: 89,
    kerapihan: 91,
    sikap: 92,
    teori: 88,
    praktik: 91,
    pendapat: 89
  });
  students = [sample];
  saveLocalState();
}

// ==================== AUTENTIKASI ADMIN & PORTAL VERIFIKASI QR ====================
function checkAdminAuthState() {
  const isLoggedIn = sessionStorage.getItem(STORAGE_KEYS.AUTH) === 'true';
  const loginScreen = document.getElementById('admin-login-screen');
  if (!loginScreen) return;
  if (isLoggedIn) {
    loginScreen.classList.add('hidden');
  } else {
    loginScreen.classList.remove('hidden');
  }
}

function handleAdminLogin(event) {
  event.preventDefault();
  const input = document.getElementById('admin-login-password');
  const errEl = document.getElementById('admin-login-error');
  const expected = String(settings.adminPassword || 'admin123');

  if (input.value === expected) {
    sessionStorage.setItem(STORAGE_KEYS.AUTH, 'true');
    errEl.classList.add('hidden');
    input.value = '';
    document.getElementById('admin-login-screen').classList.add('hidden');
    showToast('Berhasil masuk ke sistem E-PKL Pro', 'success');
    scaleCertificatePreview();
  } else {
    errEl.classList.remove('hidden');
    input.focus();
  }
}

function toggleLoginPasswordVisibility() {
  const input = document.getElementById('admin-login-password');
  if (input) {
    input.type = input.type === 'password' ? 'text' : 'password';
  }
}

function logoutAdmin() {
  sessionStorage.removeItem(STORAGE_KEYS.AUTH);
  document.getElementById('admin-login-screen').classList.remove('hidden');
  toggleSidebar(false);
}

function activateStudentPortalMode(queryKey) {
  isPortalMode = true;
  document.getElementById('admin-login-screen').classList.add('hidden');
  document.getElementById('sidebar').classList.add('hidden');
  document.getElementById('admin-topbar').classList.add('hidden');
  document.getElementById('cert-admin-controls').classList.add('hidden');

  const portalBar = document.getElementById('student-portal-bar');
  portalBar.classList.remove('hidden');
  portalBar.classList.add('flex');

  document.querySelectorAll('.tab-view').forEach(el => el.classList.add('hidden'));
  document.getElementById('tab-sertifikat').classList.remove('hidden');

  const keyLower = String(queryKey).trim().toLowerCase();
  const found = students.find(
    s => String(s.nis).toLowerCase() === keyLower || String(s.id).toLowerCase() === keyLower
  );

  if (found) {
    document.getElementById('portal-school-subtitle').textContent =
      `${found.nama} (${found.nis}) • ${settings.schoolName}`;
    renderCertificate(found.id);
  } else {
    document.getElementById('portal-school-subtitle').textContent =
      'Data sertifikat tidak ditemukan atau tidak valid.';
    const vp = document.getElementById('cert-viewport-box');
    if (vp) {
      vp.innerHTML = '<div class="bg-white rounded-2xl p-10 text-center text-rose-700 font-bold text-sm">Sertifikat tidak ditemukan pada database resmi.</div>';
    }
    document.getElementById('portal-btn-download-pdf')?.classList.add('hidden');
  }
}

// ==================== NAVIGASI TAB & SIDEBAR ====================
function toggleSidebar(forceOpen) {
  const sidebar = document.getElementById('sidebar');
  const backdrop = document.getElementById('sidebar-backdrop');
  if (!sidebar || !backdrop) return;
  const isClosed = sidebar.classList.contains('-translate-x-full');
  const shouldOpen = typeof forceOpen === 'boolean' ? forceOpen : isClosed;

  if (shouldOpen) {
    sidebar.classList.remove('-translate-x-full');
    backdrop.classList.remove('hidden');
  } else {
    sidebar.classList.add('-translate-x-full');
    backdrop.classList.add('hidden');
  }
}

function switchTab(tabName) {
  document.querySelectorAll('.tab-view').forEach(sec => sec.classList.add('hidden'));
  const targetTab = document.getElementById('tab-' + tabName);
  if (targetTab) {
    targetTab.classList.remove('hidden');
  }

  document.querySelectorAll('.nav-btn').forEach(btn => {
    const isActive = btn.getAttribute('data-nav') === tabName;
    if (isActive) {
      btn.className = 'nav-btn w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium bg-blue-600 text-white shadow-md shadow-blue-600/20';
    } else {
      btn.className = 'nav-btn w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium text-slate-300 hover:bg-slate-800 hover:text-white transition-all';
    }
  });

  const titles = {
    dashboard: ['Dashboard Analitik', 'Ringkasan capaian nilai Praktik Kerja Lapangan (PKL)'],
    nilai: ['Daftar Peserta & Nilai', 'Kelola data siswa dan penilaian lengkap 3 aspek (Industri, Laporan, Sidang)'],
    sertifikat: ['Sertifikat & Daftar Nilai A4', 'Pratinjau sertifikat resmi, pas foto 3×4, tanda tangan digital, & ekspor PDF'],
    sheets: ['Spreadsheet & Folder Drive', 'Sinkronisasi data & aset gambar terpusat di folder "sertifikat PKL"'],
    pengaturan: ['Pengaturan & Logo Sekolah', 'Konfigurasi kop surat, logo, cap stempel, pejabat penandatangan, & bobot nilai']
  };

  if (titles[tabName]) {
    document.getElementById('page-title').textContent = titles[tabName][0];
    document.getElementById('page-subtitle').textContent = titles[tabName][1];
  }

  if (tabName === 'dashboard') {
    renderDashboard();
  } else if (tabName === 'nilai') {
    renderStudentList();
  } else if (tabName === 'sertifikat') {
    populateCertStudentSelect();
    renderCertificate(currentCertStudentId);
  } else if (tabName === 'sheets') {
    updateAssetSyncChecklist();
  }

  toggleSidebar(false);
  if (window.lucide) lucide.createIcons();
}

// ==================== KALKULASI NILAI & PREDIKAT ====================
function calculateStudentMetrics(raw) {
  const s = Object.assign({}, raw);

  const num = v => {
    const parsed = parseFloat(v);
    return isNaN(parsed) ? 0 : Math.min(100, Math.max(0, parsed));
  };

  s.disiplin = num(s.disiplin);
  s.motivasi = num(s.motivasi);
  s.kualitas = num(s.kualitas);
  s.inisiatif = num(s.inisiatif);
  s.perilaku = num(s.perilaku);
  s.rataIndustri = Number(((s.disiplin + s.motivasi + s.kualitas + s.inisiatif + s.perilaku) / 5).toFixed(2));

  s.sistematika = num(s.sistematika);
  s.bahasa = num(s.bahasa);
  s.lampiran = num(s.lampiran);
  s.kerapihan = num(s.kerapihan);
  s.rataLaporan = Number(((s.sistematika + s.bahasa + s.lampiran + s.kerapihan) / 4).toFixed(2));

  s.sikap = num(s.sikap);
  s.teori = num(s.teori);
  s.praktik = num(s.praktik);
  s.pendapat = num(s.pendapat);
  s.rataSidang = Number(((s.sikap + s.teori + s.praktik + s.pendapat) / 4).toFixed(2));

 const wInd = numOrDefault(settings.weightIndustri, 50);
  const wLap = numOrDefault(settings.weightLaporan, 25);
  const wSid = numOrDefault(settings.weightSidang, 25);
  const totalWeight = wInd + wLap + wSid;

  const finalScore = totalWeight > 0
    ? ((s.rataIndustri * wInd) + (s.rataLaporan * wLap) + (s.rataSidang * wSid)) / totalWeight
    : 0;
  s.nilaiAkhir = Number(finalScore.toFixed(2));

  const minSB = numOrDefault(settings.minSangatBaik, 90);
  const minB = numOrDefault(settings.minBaik, 80);
  const minC = numOrDefault(settings.minCukup, 70);

  if (s.nilaiAkhir >= minSB) {
    s.hasil = 'Sangat Baik';
  } else if (s.nilaiAkhir >= minB) {
    s.hasil = 'Baik';
  } else if (s.nilaiAkhir >= minC) {
    s.hasil = 'Cukup';
  } else {
    s.hasil = 'Kurang';
  }

  return s;
}

function recalculateAllStudents() {
  students = students.map((s, idx) => {
    const updated = calculateStudentMetrics(s);
    updated.no = idx + 1;
    return updated;
  });
}

function getGradeBadgeClasses(hasil) {
  switch (hasil) {
    case 'Sangat Baik':
      return 'bg-emerald-100 text-emerald-800 border-emerald-200';
    case 'Baik':
      return 'bg-blue-100 text-blue-800 border-blue-200';
    case 'Cukup':
      return 'bg-amber-100 text-amber-800 border-amber-200';
    default:
      return 'bg-rose-100 text-rose-800 border-rose-200';
  }
}

// ==================== REFRESH SEMUA TAMPILAN ====================
function refreshAllViews() {
  recalculateAllStudents();
  applySchoolBranding();
  updateFilterOptions();
  renderDashboard();
  renderStudentList();
  populateCertStudentSelect();
  renderCertificate(currentCertStudentId);
  updateAssetSyncChecklist();
  if (window.lucide) lucide.createIcons();
}

function applySchoolBranding() {
  const schoolName = settings.schoolName || DEFAULT_SETTINGS.schoolName;
  const loginLabel = document.getElementById('login-school-label');
  const sidebarLabel = document.getElementById('sidebar-school-name');
  if (loginLabel) loginLabel.textContent = schoolName;
  if (sidebarLabel) sidebarLabel.textContent = schoolName;

  const folderNameLabel = document.getElementById('gs-folder-name-label');
  if (folderNameLabel) {
    folderNameLabel.textContent = settings.driveFolderName || 'sertifikat PKL';
  }
  const photoFolderLabel = document.getElementById('gs-photo-folder-name-label');
  if (photoFolderLabel) {
    photoFolderLabel.textContent = settings.photoFolderName || 'Foto Peserta PKL';
  }
}

// ==================== RENDER DASHBOARD & GRAFIK ====================
function renderDashboard() {
  const total = students.length;
  const minPass = numOrDefault(settings.minCukup, 70);

  let sumFinal = 0;
  let passedCount = 0;
  const companies = new Set();
  const gradeCounts = { 'Sangat Baik': 0, 'Baik': 0, 'Cukup': 0, 'Kurang': 0 };
  const jurusanStats = {};

  students.forEach(s => {
    sumFinal += Number(s.nilaiAkhir) || 0;
    if ((Number(s.nilaiAkhir) || 0) >= minPass) passedCount++;
    if (s.perusahaan) companies.add(s.perusahaan.trim().toLowerCase());

    if (gradeCounts[s.hasil] !== undefined) {
      gradeCounts[s.hasil]++;
    }

    const jur = s.jurusan || 'Lainnya';
    if (!jurusanStats[jur]) {
      jurusanStats[jur] = { sum: 0, count: 0 };
    }
    jurusanStats[jur].sum += Number(s.nilaiAkhir) || 0;
    jurusanStats[jur].count++;
  });

  const avgScore = total ? (sumFinal / total).toFixed(2) : '0.00';
  const passRate = total ? Math.round((passedCount / total) * 100) : 0;

  document.getElementById('kpi-total').textContent = total;
  document.getElementById('kpi-avg').textContent = avgScore;
  document.getElementById('kpi-pass').textContent = passRate + '%';
  document.getElementById('kpi-pass-sub').textContent = `${passedCount} dari ${total} siswa lulus`;
  document.getElementById('kpi-companies').textContent = companies.size;

  const topBody = document.getElementById('top-students-body');
  const sorted = [...students].sort((a, b) => b.nilaiAkhir - a.nilaiAkhir).slice(0, 5);

  if (sorted.length === 0) {
    topBody.innerHTML = `<tr><td colspan="8" class="py-6 text-center text-slate-400">Belum ada data peserta PKL.</td></tr>`;
  } else {
    topBody.innerHTML = sorted.map((s, idx) => `
      <tr class="hover:bg-slate-50 transition">
        <td class="py-3 px-4 font-extrabold text-blue-700">#${idx + 1}</td>
        <td class="py-3 px-4 font-mono text-slate-600">${escapeHtml(s.nis)}</td>
        <td class="py-3 px-4 font-bold text-slate-900">${escapeHtml(s.nama)}</td>
        <td class="py-3 px-4 text-slate-600">${escapeHtml(s.jurusan)}</td>
        <td class="py-3 px-4 text-slate-600">${escapeHtml(s.perusahaan)}</td>
        <td class="py-3 px-4 text-center font-extrabold text-slate-900">${s.nilaiAkhir.toFixed(2)}</td>
        <td class="py-3 px-4 text-center">
          <span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${getGradeBadgeClasses(s.hasil)}">${escapeHtml(s.hasil)}</span>
        </td>
        <td class="py-3 px-4 text-right">
          <button onclick="viewStudentCertificate('${s.id}')" class="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold text-[11px]">
            Sertifikat
          </button>
        </td>
      </tr>
    `).join('');
  }

  renderDashboardCharts(gradeCounts, jurusanStats);
}

function renderDashboardCharts(gradeCounts, jurusanStats) {
  if (typeof Chart === 'undefined') return;

  const ctxPred = document.getElementById('chart-predikat');
  if (ctxPred) {
    if (chartPredikatInstance) chartPredikatInstance.destroy();
    chartPredikatInstance = new Chart(ctxPred, {
      type: 'doughnut',
      data: {
        labels: ['Sangat Baik', 'Baik', 'Cukup', 'Kurang'],
        datasets: [{
          data: [gradeCounts['Sangat Baik'], gradeCounts['Baik'], gradeCounts['Cukup'], gradeCounts['Kurang']],
          backgroundColor: ['#10b981', '#2563eb', '#f59e0b', '#ef4444'],
          borderWidth: 2,
          borderColor: '#ffffff'
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'bottom', labels: { font: { size: 11, family: 'Plus Jakarta Sans' } } }
        }
      }
    });
  }

  const ctxJur = document.getElementById('chart-jurusan');
  if (ctxJur) {
    if (chartJurusanInstance) chartJurusanInstance.destroy();
    const labels = Object.keys(jurusanStats);
    const values = labels.map(k => Number((jurusanStats[k].sum / jurusanStats[k].count).toFixed(2)));

    chartJurusanInstance = new Chart(ctxJur, {
      type: 'bar',
      data: {
        labels: labels.length ? labels : ['Belum Ada Data'],
        datasets: [{
          label: 'Rata-rata Nilai Akhir',
          data: values.length ? values : [0],
          backgroundColor: '#102a71',
          borderRadius: 8
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          y: { beginAtZero: true, max: 100 }
        },
        plugins: {
          legend: { display: false }
        }
      }
    });
  }
}

// ==================== DAFTAR PESERTA ADAPTIF (MOBILE CARDS & TABLET/DESKTOP TABLE) ====================
function updateFilterOptions() {
  const select = document.getElementById('filter-jurusan');
  if (!select) return;
  const currentVal = select.value;
  const jurusanSet = new Set(students.map(s => s.jurusan).filter(Boolean));

  select.innerHTML = '<option value="">Semua Jurusan</option>' +
    Array.from(jurusanSet).sort().map(j => `<option value="${escapeHtml(j)}">${escapeHtml(j)}</option>`).join('');

  if (jurusanSet.has(currentVal)) {
    select.value = currentVal;
  }
}

function handleFilterChange() {
  renderStudentList();
}

function getFilteredStudents() {
  const query = (document.getElementById('search-input')?.value || '').trim().toLowerCase();
  const filterJurusan = document.getElementById('filter-jurusan')?.value || '';
  const filterHasil = document.getElementById('filter-hasil')?.value || '';

  return students.filter(s => {
    const matchQuery = !query ||
      String(s.nis).toLowerCase().includes(query) ||
      String(s.nama).toLowerCase().includes(query) ||
      String(s.perusahaan).toLowerCase().includes(query) ||
      String(s.jurusan).toLowerCase().includes(query);

    const matchJurusan = !filterJurusan || s.jurusan === filterJurusan;
    const matchHasil = !filterHasil || s.hasil === filterHasil;

    return matchQuery && matchJurusan && matchHasil;
  });
}

function renderStudentList() {
  const filtered = getFilteredStudents();
  const countInfo = document.getElementById('table-count-info');
  if (countInfo) {
    countInfo.textContent = `Menampilkan ${filtered.length} dari ${students.length} peserta PKL`;
  }

  renderMobileStudentCards(filtered);
  renderDesktopStudentTable(filtered);

  if (window.lucide) {
    lucide.createIcons();
  }
}

/**
 * A. Render Daftar Peserta dalam Format Kartu Responsif untuk Mode Mobile (< 768px)
 */
function renderMobileStudentCards(list) {
  const container = document.getElementById('mobile-student-cards');
  if (!container) return;

  if (list.length === 0) {
    container.innerHTML = `
      <div class="p-8 text-center text-slate-400 text-xs">
        Tidak ada data peserta PKL yang sesuai filter pencarian.
      </div>
    `;
    return;
  }

  container.innerHTML = list.map((s, idx) => `
    <article class="mobile-student-card">
      <div class="mobile-card-header">
        <div class="mobile-card-identity">
          <span class="mobile-card-number">${idx + 1}</span>
          <div class="min-w-0">
            <h4 class="mobile-card-name">${escapeHtml(s.nama)}</h4>
            <div class="mobile-card-nis">NIS: ${escapeHtml(s.nis)}</div>
          </div>
        </div>
        <span class="shrink-0 px-2.5 py-1 rounded-full text-[11px] font-bold border ${getGradeBadgeClasses(s.hasil)}">
          ${escapeHtml(s.hasil)}
        </span>
      </div>

      <div class="mobile-card-meta">
        <div class="mobile-card-meta-row">
          <i data-lucide="graduation-cap" class="w-3.5 h-3.5 text-blue-600 shrink-0"></i>
          <span class="truncate font-medium text-slate-700">${escapeHtml(s.jurusan || '-')}</span>
        </div>
        <div class="mobile-card-meta-row">
          <i data-lucide="building-2" class="w-3.5 h-3.5 text-amber-600 shrink-0"></i>
          <span class="truncate">${escapeHtml(s.perusahaan || '-')}</span>
        </div>
      </div>

      <div class="mobile-score-grid">
        <div class="mobile-score-box">
          <span class="mobile-score-label">Industri</span>
          <span class="mobile-score-val">${Number(s.rataIndustri).toFixed(1)}</span>
        </div>
        <div class="mobile-score-box">
          <span class="mobile-score-label">Laporan</span>
          <span class="mobile-score-val">${Number(s.rataLaporan).toFixed(1)}</span>
        </div>
        <div class="mobile-score-box">
          <span class="mobile-score-label">Sidang</span>
          <span class="mobile-score-val">${Number(s.rataSidang).toFixed(1)}</span>
        </div>
        <div class="mobile-score-box final-score">
          <span class="mobile-score-label">Akhir</span>
          <span class="mobile-score-val">${Number(s.nilaiAkhir).toFixed(2)}</span>
        </div>
      </div>

      <div class="mobile-card-actions" style="grid-template-columns: repeat(2, minmax(0, 1fr));">
        <button type="button" onclick="viewStudentCertificate('${s.id}')" class="bg-blue-600 hover:bg-blue-700 text-white shadow-xs">
          <i data-lucide="award" class="w-3.5 h-3.5"></i>
          <span>Sertifikat</span>
        </button>
        <button type="button" onclick="triggerQuickStudentPhotoUpload('${s.id}')" class="${getStudentPhotoSrc(s) ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200' : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200'}">
          <i data-lucide="camera" class="w-3.5 h-3.5"></i>
          <span>${getStudentPhotoSrc(s) ? 'Ganti Foto' : 'Upload Foto'}</span>
        </button>
        <button type="button" onclick="openStudentModal('${s.id}')" class="bg-slate-100 hover:bg-slate-200 text-slate-800">
          <i data-lucide="edit-3" class="w-3.5 h-3.5"></i>
          <span>Edit</span>
        </button>
        <button type="button" onclick="deleteStudent('${s.id}')" class="bg-rose-50 hover:bg-rose-100 text-rose-700">
          <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
          <span>Hapus</span>
        </button>
      </div>
    </article>
  `).join('');
}

/**
 * B. Render Tabel 25 Kolom untuk Mode Tablet (768px - 1023px) & Desktop (>= 1024px)
 */
function renderDesktopStudentTable(list) {
  const tbody = document.getElementById('nilai-table-body');
  if (!tbody) return;

  if (list.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="26" class="py-10 text-center text-slate-400">
          Belum ada data peserta PKL yang sesuai filter. Klik <strong>Tambah Peserta</strong> atau <strong>Import Excel/CSV</strong>.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = list.map((s, idx) => `
    <tr class="hover:bg-blue-50/50 transition bg-white">
      <td class="py-2.5 px-3 text-center font-bold text-slate-600 sticky-col-1 bg-white border-r border-slate-200">${idx + 1}</td>
      <td class="py-2.5 px-3 font-mono text-slate-700 sticky-col-2 bg-white border-r border-slate-200">${escapeHtml(s.nis)}</td>
      <td class="py-2.5 px-3 font-bold text-slate-900 sticky-col-3 bg-white border-r border-slate-200">${escapeHtml(s.nama)}</td>
      <td class="py-2.5 px-3 text-slate-700 whitespace-nowrap">${escapeHtml(s.jurusan)}</td>
      <td class="py-2.5 px-3 text-slate-700 whitespace-nowrap">${escapeHtml(s.perusahaan)}</td>
      <td class="py-2.5 px-3 text-center text-slate-600 whitespace-nowrap">${escapeHtml(s.tglLahir || '-')}</td>
      <td class="py-2.5 px-3 text-slate-600 border-r border-slate-200 whitespace-nowrap">${escapeHtml(s.tempatLahir || '-')}</td>

      <!-- Industri -->
      <td class="py-2.5 px-2 text-center">${s.disiplin}</td>
      <td class="py-2.5 px-2 text-center">${s.motivasi}</td>
      <td class="py-2.5 px-2 text-center">${s.kualitas}</td>
      <td class="py-2.5 px-2 text-center">${s.inisiatif}</td>
      <td class="py-2.5 px-2 text-center">${s.perilaku}</td>
      <td class="py-2.5 px-3 text-center font-extrabold text-blue-800 bg-blue-50/60 border-r border-slate-200">${s.rataIndustri.toFixed(2)}</td>

      <!-- Laporan -->
      <td class="py-2.5 px-2 text-center">${s.sistematika}</td>
      <td class="py-2.5 px-2 text-center">${s.bahasa}</td>
      <td class="py-2.5 px-2 text-center">${s.lampiran}</td>
      <td class="py-2.5 px-2 text-center">${s.kerapihan}</td>
      <td class="py-2.5 px-3 text-center font-extrabold text-indigo-800 bg-indigo-50/60 border-r border-slate-200">${s.rataLaporan.toFixed(2)}</td>

      <!-- Sidang -->
      <td class="py-2.5 px-2 text-center">${s.sikap}</td>
      <td class="py-2.5 px-2 text-center">${s.teori}</td>
      <td class="py-2.5 px-2 text-center">${s.praktik}</td>
      <td class="py-2.5 px-2 text-center">${s.pendapat}</td>
      <td class="py-2.5 px-3 text-center font-extrabold text-teal-800 bg-teal-50/60 border-r border-slate-200">${s.rataSidang.toFixed(2)}</td>

      <!-- Nilai Akhir & Hasil -->
      <td class="py-2.5 px-3 text-center font-extrabold text-amber-900 bg-amber-50">${s.nilaiAkhir.toFixed(2)}</td>
      <td class="py-2.5 px-3 text-center border-r border-slate-200 whitespace-nowrap">
        <span class="px-2 py-0.5 rounded-full text-[11px] font-bold border ${getGradeBadgeClasses(s.hasil)}">${escapeHtml(s.hasil)}</span>
      </td>

      <!-- Aksi -->
      <td class="py-2.5 px-3 text-center whitespace-nowrap">
        <div class="inline-flex items-center gap-1">
          <button onclick="viewStudentCertificate('${s.id}')" class="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold" title="Buka Sertifikat">
            Sertifikat
          </button>
          <button
            onclick="triggerQuickStudentPhotoUpload('${s.id}')"
            class="px-2 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 ${getStudentPhotoSrc(s) ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200' : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200'}"
            title="${getStudentPhotoSrc(s) ? 'Ganti Pas Foto 3x4' : 'Upload Pas Foto 3x4'}"
          >
            <i data-lucide="camera" class="w-3.5 h-3.5"></i>
            <span>${getStudentPhotoSrc(s) ? 'Foto ✓' : 'Foto'}</span>
          </button>
          <button onclick="openStudentModal('${s.id}')" class="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700" title="Edit Data">
            <i data-lucide="edit-3" class="w-3.5 h-3.5"></i>
          </button>
          <button onclick="deleteStudent('${s.id}')" class="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600" title="Hapus Data">
            <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
          </button>
        </div>
      </td>
    </tr>
  `).join('');
}

// ==================== MODAL INPUT / EDIT DATA PESERTA ====================
function openStudentModal(studentId = null) {
  const modal = document.getElementById('student-modal');
  const title = document.getElementById('modal-title');
  const form = document.getElementById('student-form');
  form.reset();

  modalPendingPhotoBase64 = null;
  const fotoInput = document.getElementById('f-foto-input');
  if (fotoInput) fotoInput.value = '';

  if (studentId) {
    const s = students.find(item => item.id === studentId);
    if (!s) return;
    title.textContent = 'Edit Data Nilai Peserta PKL';
    document.getElementById('f-id').value = s.id;
    document.getElementById('f-nis').value = s.nis;
    document.getElementById('f-nama').value = s.nama;
    document.getElementById('f-jurusan').value = s.jurusan;
    document.getElementById('f-perusahaan').value = s.perusahaan;
    document.getElementById('f-tempatLahir').value = s.tempatLahir || '';
    document.getElementById('f-tglLahir').value = s.tglLahir || '';

    document.getElementById('f-disiplin').value = s.disiplin;
    document.getElementById('f-motivasi').value = s.motivasi;
    document.getElementById('f-kualitas').value = s.kualitas;
    document.getElementById('f-inisiatif').value = s.inisiatif;
    document.getElementById('f-perilaku').value = s.perilaku;

    document.getElementById('f-sistematika').value = s.sistematika;
    document.getElementById('f-bahasa').value = s.bahasa;
    document.getElementById('f-lampiran').value = s.lampiran;
    document.getElementById('f-kerapihan').value = s.kerapihan;

    document.getElementById('f-sikap').value = s.sikap;
    document.getElementById('f-teori').value = s.teori;
    document.getElementById('f-praktik').value = s.praktik;
    document.getElementById('f-pendapat').value = s.pendapat;

    const currentPhoto = getStudentPhotoSrc(s);
    updateModalPhotoUI(
      currentPhoto,
      currentPhoto
        ? 'Pas foto 3×4 sudah tersimpan. Klik "Upload / Ganti Foto" untuk menggantinya.'
        : 'Belum ada foto. Unggah pas foto 3×4 agar otomatis tampil di sertifikat & tersimpan di Drive.'
    );
  } else {
    title.textContent = 'Tambah Data Nilai Peserta PKL';
    document.getElementById('f-id').value = '';
    updateModalPhotoUI(
      '',
      'Belum ada foto. Foto yang diunggah akan otomatis tersimpan di folder khusus Google Drive & sinkron dengan database.'
    );

    let restored = false;
    try {
      const draftRaw = localStorage.getItem(STORAGE_KEYS.DRAFT);
      if (draftRaw) {
        const draft = JSON.parse(draftRaw);
        Object.keys(draft).forEach(key => {
          const el = document.getElementById('f-' + key);
          if (el) el.value = draft[key];
        });
        restored = true;
      }
    } catch (e) {
      restored = false;
    }

    if (!restored) {
      const defaultVal = 85;
      ['disiplin', 'motivasi', 'kualitas', 'inisiatif', 'perilaku', 'sistematika', 'bahasa', 'lampiran', 'kerapihan', 'sikap', 'teori', 'praktik', 'pendapat'].forEach(k => {
        document.getElementById('f-' + k).value = defaultVal;
      });
    }
  }

  recalcModalScores();
  modal.classList.remove('hidden');
  modal.classList.add('flex');
  if (window.lucide) lucide.createIcons();
}

async function saveStudentForm(event) {
  event.preventDefault();
  const existingId = document.getElementById('f-id').value;
  const existingStudent = existingId ? students.find(s => s.id === existingId) : null;
  const oldFotoUrl = existingStudent ? (existingStudent.fotoUrl || '') : '';
  const pendingPhoto = modalPendingPhotoBase64;

  const rawData = {
    id: existingId || ('std_' + Date.now()),
    nis: document.getElementById('f-nis').value.trim(),
    nama: document.getElementById('f-nama').value.trim(),
    jurusan: document.getElementById('f-jurusan').value.trim(),
    perusahaan: document.getElementById('f-perusahaan').value.trim(),
    tempatLahir: document.getElementById('f-tempatLahir').value.trim(),
    tglLahir: document.getElementById('f-tglLahir').value.trim(),
    disiplin: document.getElementById('f-disiplin').value,
    motivasi: document.getElementById('f-motivasi').value,
    kualitas: document.getElementById('f-kualitas').value,
    inisiatif: document.getElementById('f-inisiatif').value,
    perilaku: document.getElementById('f-perilaku').value,
    sistematika: document.getElementById('f-sistematika').value,
    bahasa: document.getElementById('f-bahasa').value,
    lampiran: document.getElementById('f-lampiran').value,
    kerapihan: document.getElementById('f-kerapihan').value,
    sikap: document.getElementById('f-sikap').value,
    teori: document.getElementById('f-teori').value,
    praktik: document.getElementById('f-praktik').value,
    pendapat: document.getElementById('f-pendapat').value,
    fotoUrl: existingStudent ? (existingStudent.fotoUrl || '') : ''
  };

  const processed = calculateStudentMetrics(rawData);

  if (pendingPhoto === '') {
    processed.fotoUrl = '';
    delete studentPhotoBase64Cache[processed.id];
    pendingPhotoIds.delete(String(processed.id));
    pendingPhotoDeleteIds.add(String(processed.id));
  } else if (typeof pendingPhoto === 'string' && pendingPhoto.startsWith('data:image/')) {
    studentPhotoBase64Cache[processed.id] = pendingPhoto;
    pendingPhotoDeleteIds.delete(String(processed.id));
    pendingPhotoIds.add(String(processed.id));
  }

  const hasCloudUrl = validateGasUrl(getGasWebAppUrl()).valid;
  if (existingId) {
    const idx = students.findIndex(s => s.id === existingId);
    if (idx !== -1) {
      students[idx] = processed;
    }
    if (!hasCloudUrl) showToast('Data peserta diperbarui secara lokal', 'success');
  } else {
    students.push(processed);
    currentCertStudentId = processed.id;
    if (!hasCloudUrl) showToast('Peserta baru ditambahkan secara lokal', 'success');
  }

  modalPendingPhotoBase64 = null;
  closeStudentModal(true);
  saveLocalState();
  refreshAllViews();

  // Langkah 1: Simpan/update baris peserta ke Google Sheets DULU (tanpa terblokir hasLoadedFromCloud)
  // Langkah 2: Baru unggah/hapus foto ke Drive agar kolom FotoURL langsung terisi di baris tersebut
  const submitBtn = event.submitter || event.target.querySelector('button[type="submit"]');
  const origBtnText = submitBtn ? submitBtn.textContent : '';
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Menyimpan...';
  }

  try {
    if (hasCloudUrl) {
      const upsertRes = await upsertStudentToGoogleSheets(processed, pendingPhoto === '');
      if (upsertRes.ok) {
        showToast(
          existingId ? 'Data peserta berhasil diperbarui di Database!' : 'Peserta baru berhasil masuk ke Database!',
          'success'
        );
      } else {
        showToast('Data tersimpan lokal, tapi GAGAL masuk Database: ' + upsertRes.message, 'error');
      }
    }

    if (pendingPhoto === '' && !oldFotoUrl) {
      pendingPhotoDeleteIds.delete(String(processed.id));
    } else if (pendingPhoto !== null) {
      const ok = await uploadStudentPhotoToDrive(processed, pendingPhoto, oldFotoUrl);
      if (ok) {
        const sheetUpdated = processed._lastPhotoSheetUpdated;
        delete processed._lastPhotoSheetUpdated;
        saveLocalState();
        refreshAllViews();
        if (pendingPhoto !== '' && sheetUpdated === false && hasCloudUrl) {
          await upsertStudentToGoogleSheets(processed, false);
        }
      } else {
        setCloudSyncIndicator('error', 'Foto gagal (data peserta aman)');
        showToast('Data peserta tetap aman di aplikasi. Periksa akses folder/deployment lalu coba sinkronisasi foto ulang.', 'info');
      }
    }
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = origBtnText;
    }
  }
}

function closeStudentModal(clearDraft = false) {
  const modal = document.getElementById('student-modal');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
  if (clearDraft) {
    localStorage.removeItem(STORAGE_KEYS.DRAFT);
  }
}

function saveStudentDraft() {
  if (document.getElementById('f-id').value) return;
  const fields = ['nis', 'nama', 'jurusan', 'perusahaan', 'tempatLahir', 'tglLahir', 'disiplin', 'motivasi', 'kualitas', 'inisiatif', 'perilaku', 'sistematika', 'bahasa', 'lampiran', 'kerapihan', 'sikap', 'teori', 'praktik', 'pendapat'];
  const draft = {};
  fields.forEach(k => {
    const el = document.getElementById('f-' + k);
    if (el) draft[k] = el.value;
  });
  try {
    localStorage.setItem(STORAGE_KEYS.DRAFT, JSON.stringify(draft));
  } catch (e) {}
}

function recalcModalScores() {
  const calc = calculateStudentMetrics({
    disiplin: document.getElementById('f-disiplin').value,
    motivasi: document.getElementById('f-motivasi').value,
    kualitas: document.getElementById('f-kualitas').value,
    inisiatif: document.getElementById('f-inisiatif').value,
    perilaku: document.getElementById('f-perilaku').value,
    sistematika: document.getElementById('f-sistematika').value,
    bahasa: document.getElementById('f-bahasa').value,
    lampiran: document.getElementById('f-lampiran').value,
    kerapihan: document.getElementById('f-kerapihan').value,
    sikap: document.getElementById('f-sikap').value,
    teori: document.getElementById('f-teori').value,
    praktik: document.getElementById('f-praktik').value,
    pendapat: document.getElementById('f-pendapat').value
  });

  document.getElementById('live-rata-industri').textContent = calc.rataIndustri.toFixed(2);
  document.getElementById('live-rata-laporan').textContent = calc.rataLaporan.toFixed(2);
  document.getElementById('live-rata-sidang').textContent = calc.rataSidang.toFixed(2);
  document.getElementById('live-nilai-akhir').textContent = calc.nilaiAkhir.toFixed(2);
  document.getElementById('live-hasil').textContent = 'Predikat: ' + calc.hasil;
}

async function deleteStudent(studentId) {
  const target = students.find(s => s.id === studentId);
  if (!target) return;
  if (!confirm(`Hapus data peserta "${target.nama}" (${target.nis})?`)) return;

  students = students.filter(s => s.id !== studentId);
  delete studentPhotoBase64Cache[studentId];
  pendingPhotoIds.delete(String(studentId));
  pendingPhotoDeleteIds.delete(String(studentId));
  if (students.length === 0) {
    allowEmptyCloudSync = true;
  }
  if (currentCertStudentId === studentId) {
    currentCertStudentId = students[0] ? students[0].id : null;
  }

  saveLocalState();
  refreshAllViews();

  if (target.fotoUrl && validateGasUrl(getGasWebAppUrl()).valid) {
    await uploadStudentPhotoToDrive(target, '', target.fotoUrl);
  }
  if (validateGasUrl(getGasWebAppUrl()).valid) {
    const delRes = await deleteStudentFromGoogleSheets(target);
    if (!delRes.ok) {
      showToast('Dihapus lokal, tapi gagal menghapus di Database: ' + delRes.message, 'error');
      return;
    }
  }
  showToast('Data peserta dihapus dari aplikasi & Database', 'info');
}

function clearAllData() {
  if (!confirm('Hapus SELURUH data peserta PKL dari daftar ini?')) return;
  students = [];
  Object.keys(studentPhotoBase64Cache).forEach(id => delete studentPhotoBase64Cache[id]);
  pendingPhotoIds.clear();
  pendingPhotoDeleteIds.clear();
  allowEmptyCloudSync = true;
  currentCertStudentId = null;
  saveLocalState();
  refreshAllViews();
  scheduleAutoSyncToCloud();
  showToast('Seluruh data peserta dikosongkan', 'info');
}

// ==================== IMPORT & EXPORT EXCEL / CSV ====================
function downloadExcelTemplate() {
  if (typeof XLSX === 'undefined') return;
  const headers = [[
    'No', 'NIS', 'Nama', 'Jurusan', 'Nama perusahaan', 'Tgl lahir', 'Tempat lahir',
    'Disiplin kerja', 'Kemajuan dan motifasi kerja', 'Kualitas kerja', 'Inisatif kerja dan keaktifan kerja', 'Prilaku', 'Rata-rata Industri',
    'Sistematika penulisan laporan', 'Penggunaan bahasa indonesia', 'Kelengkapan lampuran', 'Ditik dan jilid rapih', 'Rata-rata Laporan',
    'Sikap', 'Teori', 'Praktik', 'Kemampuan mengemukankan pendapat', 'Rata-rata Sidang',
    'Nilai akhir', 'Hasil'
  ], [
    1, '242510002', 'Agung Ali Purnama', 'Rekayasa Perangkat Lunak', 'Kantor BLK Darul Muminin', '2008-01-13', 'Garut',
    90, 92, 88, 90, 94, 90.8,
    89, 91, 90, 92, 90.5,
    92, 88, 90, 91, 90.25,
    90.59, 'Sangat Baik'
  ]];

  const ws = XLSX.utils.aoa_to_sheet(headers);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'TemplateNilaiPKL');
  XLSX.writeFile(wb, 'Template_Import_Nilai_PKL_25_Kolom.xlsx');
}

function handleImportFile(event) {
  const file = event.target.files[0];
  if (!file || typeof XLSX === 'undefined') return;

  const reader = new FileReader();
  reader.onload = async function (e) {
    try {
      const data = new Uint8Array(e.target.result);
      const workbook = XLSX.read(data, { type: 'array' });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(firstSheet, { header: 1 });
      const textRows = XLSX.utils.sheet_to_json(firstSheet, { header: 1, raw: false });

      const importedStudents = [];
      let importedCount = 0;
      for (let i = 1; i < rows.length; i++) {
        const r = rows[i];
        const tr = textRows[i] || r;
        if (!r || (!r[1] && !r[2])) continue;

        const studentObj = calculateStudentMetrics({
          id: 'std_imp_' + Date.now() + '_' + i,
          nis: String(tr[1] || r[1] || '').trim(),
          nama: String(r[2] || '').trim(),
          jurusan: String(r[3] || '').trim(),
          perusahaan: String(r[4] || '').trim(),
          tglLahir: String(tr[5] || r[5] || '').trim(),
          tempatLahir: String(r[6] || '').trim(),
          // ...sisa field nilai di bawahnya tetap sama
          disiplin: r[7],
          motivasi: r[8],
          kualitas: r[9],
          inisiatif: r[10],
          perilaku: r[11],
          sistematika: r[13],
          bahasa: r[14],
          lampiran: r[15],
          kerapihan: r[16],
          sikap: r[18],
          teori: r[19],
          praktik: r[20],
          pendapat: r[21]
        });

        students.push(studentObj);
        importedStudents.push(studentObj);
        importedCount++;
      }

      saveLocalState();
      refreshAllViews();

      if (importedStudents.length > 0 && validateGasUrl(getGasWebAppUrl()).valid) {
        const upRes = await upsertStudentsBatchToGoogleSheets(importedStudents);
        if (upRes.ok) {
          showToast(`Berhasil mengimpor ${importedCount} peserta & tersimpan ke Google Sheets!`, 'success');
        } else {
          showToast(`Diimpor lokal (${importedCount} peserta), namun GAGAL masuk Database: ${upRes.message}`, 'error');
        }
      } else {
        showToast(`Berhasil mengimpor ${importedCount} data peserta PKL`, 'success');
      }
    } catch (err) {
      showToast('Gagal membaca file Excel/CSV: ' + err.message, 'error');
    } finally {
      event.target.value = '';
    }
  };
  reader.readAsArrayBuffer(file);
}

function exportData(format = 'xlsx') {
  if (typeof XLSX === 'undefined') return;
  const rows = [[
    'No', 'NIS', 'Nama', 'Jurusan', 'Nama perusahaan', 'Tgl lahir', 'Tempat lahir',
    'Disiplin kerja', 'Kemajuan dan motifasi kerja', 'Kualitas kerja', 'Inisatif kerja dan keaktifan kerja', 'Prilaku', 'Rata-rata Industri',
    'Sistematika penulisan laporan', 'Penggunaan bahasa indonesia', 'Kelengkapan lampuran', 'Ditik dan jilid rapih', 'Rata-rata Laporan',
    'Sikap', 'Teori', 'Praktik', 'Kemampuan mengemukankan pendapat', 'Rata-rata Sidang',
    'Nilai akhir', 'Hasil'
  ]];

  students.forEach((s, idx) => {
    rows.push([
      idx + 1, s.nis, s.nama, s.jurusan, s.perusahaan, s.tglLahir, s.tempatLahir,
      s.disiplin, s.motivasi, s.kualitas, s.inisiatif, s.perilaku, s.rataIndustri,
      s.sistematika, s.bahasa, s.lampiran, s.kerapihan, s.rataLaporan,
      s.sikap, s.teori, s.praktik, s.pendapat, s.rataSidang,
      s.nilaiAkhir, s.hasil
    ]);
  });

  const ws = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'DataNilaiPKL');
  XLSX.writeFile(wb, `Rekap_Nilai_PKL_${new Date().toISOString().slice(0, 10)}.${format}`);
}

// ==================== SERTIFIKAT & DAFTAR NILAI A4 LANDSCAPE ====================
function viewStudentCertificate(studentId) {
  currentCertStudentId = studentId;
  switchTab('sertifikat');
}

function populateCertStudentSelect() {
  const select = document.getElementById('cert-student-select');
  if (!select) return;

  if (students.length === 0) {
    select.innerHTML = '<option value="">Belum ada peserta PKL</option>';
    currentCertStudentId = null;
    return;
  }

  if (!currentCertStudentId || !students.some(s => s.id === currentCertStudentId)) {
    currentCertStudentId = students[0].id;
  }

  select.innerHTML = students.map((s, i) =>
    `<option value="${s.id}">${i + 1}. ${escapeHtml(s.nama)} (${escapeHtml(s.nis)}) — ${s.nilaiAkhir.toFixed(2)}</option>`
  ).join('');

  select.value = currentCertStudentId;
}

function prevCertStudent() {
  if (students.length === 0) return;
  const idx = students.findIndex(s => s.id === currentCertStudentId);
  const prevIdx = idx <= 0 ? students.length - 1 : idx - 1;
  renderCertificate(students[prevIdx].id);
}

function nextCertStudent() {
  if (students.length === 0) return;
  const idx = students.findIndex(s => s.id === currentCertStudentId);
  const nextIdx = idx >= students.length - 1 ? 0 : idx + 1;
  renderCertificate(students[nextIdx].id);
}

function renderCertificate(studentId) {
  if (studentId) {
    currentCertStudentId = studentId;
  }

  const select = document.getElementById('cert-student-select');
  if (select && currentCertStudentId) {
    select.value = currentCertStudentId;
  }

  const idx = students.findIndex(s => s.id === currentCertStudentId);
  const counterEl = document.getElementById('cert-student-counter');
  if (counterEl) {
    counterEl.textContent = students.length ? `${idx + 1} / ${students.length}` : '0 / 0';
  }

  const s = students[idx] || {
    nis: '-',
    nama: 'NAMA PESERTA PKL',
    jurusan: '-',
    perusahaan: '-',
    tempatLahir: '-',
    tglLahir: '',
    disiplin: 0, motivasi: 0, kualitas: 0, inisiatif: 0, perilaku: 0, rataIndustri: 0,
    sistematika: 0, bahasa: 0, lampiran: 0, kerapihan: 0, rataLaporan: 0,
    sikap: 0, teori: 0, praktik: 0, pendapat: 0, rataSidang: 0,
    nilaiAkhir: 0, hasil: 'Kurang'
  };

  const seqNum = String((idx >= 0 ? idx + 1 : 1)).padStart(3, '0');
  const year = new Date().getFullYear();
  const certNumber = `${settings.certPrefix || '421.5'}/${seqNum}/PKL/${year}`;
  const ttlText = formatTTL(s.tempatLahir, s.tglLahir);

  const setText = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };

  // Kop & Identitas Sekolah
  setText('cert-instansi', settings.instansi || '');
  setText('cert-school-name', settings.schoolName || '');
  setText('cert-school-address', settings.schoolAddress || '');
  setText('trans-school-name', settings.schoolName || '');

  // Logo Tut Wuri Handayani
  const tutwuriImg = document.getElementById('cert-tutwuri-img');
  const tutwuriSpacer = document.getElementById('cert-tutwuri-spacer');
  if (tutwuriImg && tutwuriSpacer) {
    if (settings.showTutwuri !== false && settings.tutwuriBase64) {
      tutwuriImg.src = settings.tutwuriBase64;
      tutwuriImg.classList.remove('hidden');
      tutwuriSpacer.classList.add('hidden');
    } else {
      tutwuriImg.classList.add('hidden');
      tutwuriSpacer.classList.remove('hidden');
    }
  }

  // Logo Sekolah & Watermark
  const logoImg = document.getElementById('cert-logo-img');
  const logoSpacer = document.getElementById('cert-logo-spacer');
  const watermarkImg = document.getElementById('cert-watermark-img');
  if (logoImg && logoSpacer && watermarkImg) {
    if (settings.logoBase64) {
      logoImg.src = settings.logoBase64;
      logoImg.classList.remove('hidden');
      logoSpacer.classList.add('hidden');

      watermarkImg.src = settings.logoBase64;
      watermarkImg.classList.remove('hidden');
    } else {
      logoImg.classList.add('hidden');
      logoSpacer.classList.remove('hidden');
      watermarkImg.classList.add('hidden');
    }
  }

  // Data Halaman 1
  setText('cert-number', certNumber);
  setText('cert-student-name', s.nama);
  setText('cert-student-nis', s.nis);
  setText('cert-student-ttl', ttlText);
  setText('cert-student-jurusan', s.jurusan);

  const narasiEl = document.getElementById('cert-narasi');
  if (narasiEl) {
    narasiEl.innerHTML = buildNarasiHtml(settings.certNarasi || DEFAULT_NARASI, s);
  }

  setText('cert-final-score', Number(s.nilaiAkhir).toFixed(2));
  const gradeUpper = String(s.hasil || '-').toUpperCase();
  const gradeColorClass = s.hasil === 'Sangat Baik'
    ? 'text-emerald-700'
    : s.hasil === 'Baik'
      ? 'text-[#102a71]'
      : s.hasil === 'Cukup'
        ? 'text-amber-700'
        : 'text-[#b45309]';

  const certGradeEl = document.getElementById('cert-final-grade');
  if (certGradeEl) {
    certGradeEl.textContent = gradeUpper;
    certGradeEl.className = 'text-[16px] font-extrabold ml-0.5 uppercase ' + gradeColorClass;
  }

  // Pejabat Penandatangan Halaman 1 (Kiri: Kepala Sekolah, Kanan: Ketua Pokja PKL)
  setText('cert-kepsek-name', settings.kepsekName || '');
  setText('cert-kepsek-nip', settings.kepsekNip || '');
  setText('cert-city-date', settings.cityDate || '');
  setText('cert-signer2-role', settings.signer2Role || 'Ketua Pokja PKL');
  setText('cert-signer2-name', settings.signer2Name || '');
  setText('cert-signer2-nip', settings.signer2Nip || '');

  // Data Halaman 2 (Daftar Nilai PKL)
  setText('trans-cert-number', certNumber);
  setText('trans-company', s.perusahaan || '-');
  setText('trans-name', s.nama);
  setText('trans-nis', s.nis);
  setText('trans-ttl', ttlText);
  setText('trans-jurusan', s.jurusan);

  setText('t-disiplin', s.disiplin);
  setText('t-motivasi', s.motivasi);
  setText('t-kualitas', s.kualitas);
  setText('t-inisiatif', s.inisiatif);
  setText('t-perilaku', s.perilaku);
  setText('t-rata-industri', Number(s.rataIndustri).toFixed(2));

  setText('t-sistematika', s.sistematika);
  setText('t-bahasa', s.bahasa);
  setText('t-lampiran', s.lampiran);
  setText('t-kerapihan', s.kerapihan);
  setText('t-rata-laporan', Number(s.rataLaporan).toFixed(2));

  setText('t-sikap', s.sikap);
  setText('t-teori', s.teori);
  setText('t-praktik', s.praktik);
  setText('t-pendapat', s.pendapat);
  setText('t-rata-sidang', Number(s.rataSidang).toFixed(2));

  setText('t-nilai-akhir', Number(s.nilaiAkhir).toFixed(2));
  const transHasilEl = document.getElementById('t-hasil');
  if (transHasilEl) {
    transHasilEl.textContent = gradeUpper;
    transHasilEl.className = 'font-extrabold uppercase ' + gradeColorClass;
  }

  // Pejabat Penandatangan Halaman 2 (Kiri: Kepala Sekolah, Kanan: Ketua Pokja PKL)
  setText('trans-kepsek-name', settings.kepsekName || '');
  setText('trans-kepsek-nip', settings.kepsekNip || '');
  setText('trans-city-date', settings.cityDate || '');
  setText('trans-signer2-role', settings.signer2Role || 'Ketua Pokja PKL');
  setText('trans-signer2-name', settings.signer2Name || '');
  setText('trans-signer2-nip', settings.signer2Nip || '');

  // Sinkronisasi Cap & Tanda Tangan di Halaman 1 dan Halaman 2
  renderCapAndSignaturesOnCert();

 // Render Pas Foto Peserta PKL 3x4 cm
  renderCertStudentPhoto(s);

  // Skala otomatis agar pas di layar HP, Tablet, dan Desktop
  scaleCertificatePreview();
}

function renderCapAndSignaturesOnCert() {
  const capSize = (Number(settings.capSize) || 115) + 'px';
  const ttdHeight = (Number(settings.ttdHeight) || 54) + 'px';

  // Cap Sekolah (Halaman 1 & Halaman 2)
  ['cert-kepsek-cap-img', 'trans-kepsek-cap-img'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    if (settings.capBase64) {
      el.src = settings.capBase64;
      el.style.width = capSize;
      el.classList.remove('hidden');
    } else {
      el.classList.add('hidden');
    }
  });

  // TTD Kepala Sekolah (Halaman 1 & Halaman 2)
  ['cert-kepsek-ttd-img', 'trans-kepsek-ttd-img'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    if (settings.ttdKepsekBase64) {
      el.src = settings.ttdKepsekBase64;
      el.style.height = ttdHeight;
      el.classList.remove('hidden');
    } else {
      el.classList.add('hidden');
    }
  });

  // TTD Ketua Pokja PKL / Penandatangan 2 (Halaman 1 & Halaman 2)
  ['cert-signer2-ttd-img', 'trans-signer2-ttd-img'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    if (settings.ttdSigner2Base64) {
      el.src = settings.ttdSigner2Base64;
      el.style.height = ttdHeight;
      el.classList.remove('hidden');
    } else {
      el.classList.add('hidden');
    }
  });

  // Update Pratinjau Mini & Slider di Panel TTD
  updateSignaturePanelPreviews();
}

function scaleCertificatePreview() {
  const viewport = document.getElementById('cert-viewport-box');
  const host = document.getElementById('cert-scale-host');
  const printArea = document.getElementById('print-area');
  if (!viewport || !host || !printArea) return;

  const availableWidth = viewport.clientWidth - 32;
  const nativeWidth = 1123;
  const scale = availableWidth < nativeWidth ? Math.max(0.26, availableWidth / nativeWidth) : 1;

  printArea.style.transform = `scale(${scale})`;
  host.style.width = (nativeWidth * scale) + 'px';
  host.style.height = (printArea.scrollHeight * scale) + 'px';
}

// ==================== CETAK A4 LANDSCAPE, UNDUH PDF & SIMPAN KE FOLDER "sertifikat PKL" ====================
function resetScaleForPrint() {
  const printArea = document.getElementById('print-area');
  const host = document.getElementById('cert-scale-host');
  if (printArea) {
    printArea.style.transform = 'none';
  }
  if (host) {
    host.style.width = 'auto';
    host.style.height = 'auto';
  }
}

function restoreScaleAfterPrint() {
  scaleCertificatePreview();
}

window.addEventListener('beforeprint', resetScaleForPrint);
window.addEventListener('afterprint', restoreScaleAfterPrint);

function printCertificate() {
  const certTab = document.getElementById('tab-sertifikat');
  if (certTab && certTab.classList.contains('hidden')) {
    switchTab('sertifikat');
  } else {
    renderCertificate(currentCertStudentId);
  }

  resetScaleForPrint();

  setTimeout(() => {
    window.print();
    setTimeout(restoreScaleAfterPrint, 300);
  }, 120);
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function svgDataUrlToPngDataUrl(svgDataUrl, size = 240) {
  return new Promise(resolve => {
    if (!svgDataUrl || !svgDataUrl.startsWith('data:image/svg+xml')) {
      resolve(svgDataUrl);
      return;
    }
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, size, size);
        resolve(canvas.toDataURL('image/png'));
      } catch (e) {
        resolve('');
      }
    };
    img.onerror = () => resolve('');
    img.src = svgDataUrl;
  });
}

function waitForImageReady(el) {
  return new Promise(resolve => {
    if (!el || !el.getAttribute('src')) {
      resolve();
      return;
    }
    if (el.complete) {
      if (typeof el.decode === 'function') {
        el.decode().then(resolve).catch(resolve);
      } else {
        resolve();
      }
      return;
    }
    const done = () => {
      el.removeEventListener('load', done);
      el.removeEventListener('error', done);
      resolve();
    };
    el.addEventListener('load', done);
    el.addEventListener('error', done);
  });
}

async function prepareImagesForCanvasCapture() {
  const imgIds = [
    'cert-tutwuri-img',
    'cert-logo-img',
    'cert-watermark-img',
    'cert-student-photo',
    'cert-kepsek-cap-img',
    'cert-kepsek-ttd-img',
    'cert-signer2-ttd-img',
    'trans-kepsek-cap-img',
    'trans-kepsek-ttd-img',
    'trans-signer2-ttd-img'
  ];

  const photoPlaceholder = document.getElementById('cert-student-photo-placeholder');
  const backupState = {
    images: {},
    placeholderWasHidden: photoPlaceholder ? photoPlaceholder.classList.contains('hidden') : true
  };
  const activeStudent = students.find(s => s.id === currentCertStudentId);

  for (const id of imgIds) {
    const el = document.getElementById(id);
    if (!el) continue;
    const rawSrc = el.getAttribute('src') || '';
    const wasHidden = el.classList.contains('hidden');
    backupState.images[id] = { src: rawSrc, wasHidden: wasHidden };

    if (!rawSrc || wasHidden) {
      el.removeAttribute('src');
    } else if (id === 'cert-student-photo' && !rawSrc.startsWith('data:')) {
      // Ambil Base64 dari Google Apps Script agar bebas CORS saat ekspor PDF A4
      const dataUrl = activeStudent ? await fetchStudentPhotoBase64FromGas(activeStudent) : '';
      if (dataUrl) {
        el.setAttribute('src', dataUrl);
        await waitForImageReady(el);
      } else {
        el.removeAttribute('src');
        el.classList.add('hidden');
        if (photoPlaceholder) photoPlaceholder.classList.remove('hidden');
      }
    } else if (rawSrc.startsWith('data:image/svg+xml')) {
      const pngUrl = await svgDataUrlToPngDataUrl(rawSrc, 240);
      if (pngUrl) {
        el.setAttribute('src', pngUrl);
        await waitForImageReady(el);
      } else {
        el.removeAttribute('src');
        el.classList.add('hidden');
      }
    } else {
      await waitForImageReady(el);
    }
  }
  return backupState;
}

function restoreImagesAfterCanvasCapture(backupState) {
  if (!backupState || !backupState.images) return;
  Object.keys(backupState.images).forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    const entry = backupState.images[id];
    if (entry.src) {
      el.setAttribute('src', entry.src);
    } else {
      el.removeAttribute('src');
    }
    el.classList.toggle('hidden', Boolean(entry.wasHidden));
  });

  const photoPlaceholder = document.getElementById('cert-student-photo-placeholder');
  if (photoPlaceholder) {
    photoPlaceholder.classList.toggle('hidden', Boolean(backupState.placeholderWasHidden));
  }
}

async function generateCertificatePdfDoc() {
  if (!window.jspdf || typeof html2canvas === 'undefined') {
    throw new Error('Library PDF (jsPDF / html2canvas) belum termuat. Muat ulang halaman.');
  }

  const { jsPDF } = window.jspdf;
  const page1 = document.getElementById('cert-page-1');
  const page2 = document.getElementById('cert-page-2');
  const printArea = document.getElementById('print-area');
  const host = document.getElementById('cert-scale-host');

  if (!page1 || !page2 || !printArea || !host) {
    throw new Error('Elemen halaman sertifikat tidak ditemukan.');
  }

  const prevTransform = printArea.style.transform;
  const prevHostW = host.style.width;
  const prevHostH = host.style.height;

  printArea.style.transform = 'none';
  host.style.width = '1123px';
  host.style.height = 'auto';

  const backupSrc = await prepareImagesForCanvasCapture();

  try {
    // Skala 1.5 + JPEG 0.86 menjaga teks tetap tajam sekaligus ukuran file ringan (< 600 KB)
    const canvasOpts = {
      scale: 1.5,
      useCORS: true,
      allowTaint: false,
      backgroundColor: '#ffffff',
      width: 1123,
      height: 794,
      scrollX: 0,
      scrollY: 0,
      windowWidth: 1200,
      windowHeight: 900,
      onclone: clonedDoc => {
        const clonedArea = clonedDoc.getElementById('print-area');
        if (clonedArea) clonedArea.style.transform = 'none';
      }
    };

    const canvas1 = await html2canvas(page1, canvasOpts);
    const imgData1 = canvas1.toDataURL('image/jpeg', 0.86);

    const canvas2 = await html2canvas(page2, canvasOpts);
    const imgData2 = canvas2.toDataURL('image/jpeg', 0.86);

    const pdf = new jsPDF({
      orientation: 'landscape',
      unit: 'mm',
      format: 'a4',
      compress: true
    });

    pdf.addImage(imgData1, 'JPEG', 0, 0, 297, 210, undefined, 'FAST');
    pdf.addPage('a4', 'landscape');
    pdf.addImage(imgData2, 'JPEG', 0, 0, 297, 210, undefined, 'FAST');

    return pdf;
  } finally {
    restoreImagesAfterCanvasCapture(backupSrc);
    printArea.style.transform = prevTransform;
    host.style.width = prevHostW;
    host.style.height = prevHostH;
    scaleCertificatePreview();
  }
}

async function downloadCertificatePDF() {
  const s = students.find(item => item.id === currentCertStudentId);
  if (!s) {
    showToast('Tidak ada data peserta untuk diunduh.', 'error');
    return;
  }

  const btn = isPortalMode ? document.getElementById('portal-btn-download-pdf') : document.getElementById('btn-download-pdf');
  const origHtml = btn ? btn.innerHTML : '';
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<span>Membuat PDF A4...</span>';
  }

  try {
    const pdf = await generateCertificatePdfDoc();
    const safeName = String(s.nama || 'Peserta').replace(/[^a-zA-Z0-9_-]+/g, '_');
    pdf.save(`Sertifikat_PKL_${s.nis}_${safeName}.pdf`);
    showToast('Sertifikat & Daftar Nilai PDF A4 berhasil diunduh!', 'success');
  } catch (err) {
    showToast('Gagal membuat PDF: ' + err.message, 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = origHtml;
      if (window.lucide) lucide.createIcons();
    }
  }
}

async function saveCertificatePdfToDrive() {
  const gasUrl = ensureGasUrlConfigured();
  if (!gasUrl) return;

  const s = students.find(item => item.id === currentCertStudentId);
  if (!s) {
    showToast('Pilih peserta PKL terlebih dahulu.', 'error');
    return;
  }

  const btn = document.getElementById('btn-save-pdf-drive');
  const origHtml = btn ? btn.innerHTML : '';
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<span>Menyimpan ke Drive...</span>';
  }

  try {
    const pdf = await generateCertificatePdfDoc();
    const pdfBuffer = pdf.output('arraybuffer');
    const pureBase64 = arrayBufferToBase64(pdfBuffer);

    const safeName = String(s.nama || 'Peserta').replace(/[^a-zA-Z0-9_-]+/g, '_');
    const fileName = `Sertifikat_PKL_${s.nis}_${safeName}.pdf`;

    const res = await fetch(gasUrl, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'saveCertificatePdf',
        fileName: fileName,
        pdfBase64: pureBase64
      })
    });

    const json = await parseGasJsonResponse(res);
    if (json.status === 'success') {
      if (json.folderUrl) {
        settings.driveFolderUrl = json.folderUrl;
        saveLocalState();
      }
      showToast(`PDF "${fileName}" tersimpan di folder "${settings.driveFolderName || 'sertifikat PKL'}"!`, 'success');
    } else {
      throw new Error(json.message || 'Gagal menyimpan PDF ke Drive');
    }
  } catch (err) {
    showToast('Gagal simpan ke Drive: ' + err.message, 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = origHtml;
      if (window.lucide) lucide.createIcons();
    }
  }
}

window.saveCertToDrive = saveCertificatePdfToDrive;

// ==================== KANVAS TANDA TANGAN & UPLOAD GAMBAR KE FOLDER "sertifikat PKL" ====================
function toggleSignaturePanel() {
  const panel = document.getElementById('cert-signature-panel');
  panel.classList.toggle('hidden');
  updateSignaturePanelPreviews();
}

function updateSignaturePanelPreviews() {
  const lbl1 = document.getElementById('ttd-label-kepsek');
  const lbl2 = document.getElementById('ttd-label-signer2');
  const role2 = document.getElementById('ttd-role-signer2');
  if (lbl1) lbl1.textContent = settings.kepsekName || 'Kepala Sekolah';
  if (lbl2) lbl2.textContent = settings.signer2Name || 'Penandatangan 2';
  if (role2) role2.textContent = '2. ' + (settings.signer2Role || 'Ketua Pokja PKL');

  const ttdRange = document.getElementById('ttd-size-range');
  const ttdLabel = document.getElementById('ttd-size-label');
  if (ttdRange) ttdRange.value = settings.ttdHeight || 54;
  if (ttdLabel) ttdLabel.textContent = (settings.ttdHeight || 54) + 'px';

  const p1 = document.getElementById('preview-ttd-kepsek');
  const e1 = document.getElementById('empty-ttd-kepsek');
  if (p1 && e1) {
    if (settings.ttdKepsekBase64) {
      p1.src = settings.ttdKepsekBase64;
      p1.classList.remove('hidden');
      e1.classList.add('hidden');
    } else {
      p1.classList.add('hidden');
      e1.classList.remove('hidden');
    }
  }

  const p2 = document.getElementById('preview-ttd-signer2');
  const e2 = document.getElementById('empty-ttd-signer2');
  if (p2 && e2) {
    if (settings.ttdSigner2Base64) {
      p2.src = settings.ttdSigner2Base64;
      p2.classList.remove('hidden');
      e2.classList.add('hidden');
    } else {
      p2.classList.add('hidden');
      e2.classList.remove('hidden');
    }
  }

  const badge = document.getElementById('ttd-status-badge');
  if (badge) {
    const count = (settings.ttdKepsekBase64 ? 1 : 0) + (settings.ttdSigner2Base64 ? 1 : 0);
    badge.textContent = count > 0 ? `${count}/2 Aktif` : 'Atur';
  }
}

function initSignatureCanvas() {
  sigCanvas = document.getElementById('signature-canvas');
  if (!sigCanvas) return;
  sigCtx = sigCanvas.getContext('2d');
  sigCtx.lineWidth = 2.6;
  sigCtx.lineCap = 'round';
  sigCtx.lineJoin = 'round';
  sigCtx.strokeStyle = '#0f172a';

  const getPos = e => {
    const rect = sigCanvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return {
      x: (clientX - rect.left) * (sigCanvas.width / rect.width),
      y: (clientY - rect.top) * (sigCanvas.height / rect.height)
    };
  };

  const startDraw = e => {
    isDrawingSig = true;
    const pos = getPos(e);
    sigCtx.beginPath();
    sigCtx.moveTo(pos.x, pos.y);
  };

  const moveDraw = e => {
    if (!isDrawingSig) return;
    if (e.cancelable) e.preventDefault();
    const pos = getPos(e);
    sigCtx.lineTo(pos.x, pos.y);
    sigCtx.stroke();
  };

  const endDraw = () => {
    isDrawingSig = false;
  };

  sigCanvas.addEventListener('mousedown', startDraw);
  sigCanvas.addEventListener('mousemove', moveDraw);
  window.addEventListener('mouseup', endDraw);

  sigCanvas.addEventListener('touchstart', startDraw, { passive: false });
  sigCanvas.addEventListener('touchmove', moveDraw, { passive: false });
  sigCanvas.addEventListener('touchend', endDraw);
}

function openSignaturePad(target) {
  activeSigTarget = target;
  const title = document.getElementById('sig-pad-title');
  title.textContent = target === 'kepsek'
    ? `Gambar Tanda Tangan: ${settings.kepsekName || 'Kepala Sekolah'}`
    : `Gambar Tanda Tangan: ${settings.signer2Name || 'Ketua Pokja PKL'}`;

  clearSignatureCanvas();
  const modal = document.getElementById('signature-pad-modal');
  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

function closeSignaturePad() {
  const modal = document.getElementById('signature-pad-modal');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

function clearSignatureCanvas() {
  if (sigCtx && sigCanvas) {
    sigCtx.clearRect(0, 0, sigCanvas.width, sigCanvas.height);
  }
}

async function saveSignatureFromCanvas() {
  if (!sigCanvas) return;
  const dataUrl = sigCanvas.toDataURL('image/png');
  const assetKey = activeSigTarget === 'kepsek' ? 'ttdKepsekBase64' : 'ttdSigner2Base64';

  settings[assetKey] = dataUrl;
  saveLocalState();
  renderCapAndSignaturesOnCert();
  updateAssetSyncChecklist();
  closeSignaturePad();

  await uploadAssetToDriveFolder(assetKey, dataUrl);
}

async function handleSignatureUpload(event, target) {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const cleanPng = await processTransparentImageFile(file, 450);
    const assetKey = target === 'kepsek' ? 'ttdKepsekBase64' : 'ttdSigner2Base64';
    settings[assetKey] = cleanPng;
    saveLocalState();
    renderCapAndSignaturesOnCert();
    updateAssetSyncChecklist();
    await uploadAssetToDriveFolder(assetKey, cleanPng);
  } catch (err) {
    showToast('Gagal memproses gambar tanda tangan: ' + err.message, 'error');
  } finally {
    event.target.value = '';
  }
}

async function clearSignature(target) {
  const assetKey = target === 'kepsek' ? 'ttdKepsekBase64' : 'ttdSigner2Base64';
  settings[assetKey] = '';
  saveLocalState();
  renderCapAndSignaturesOnCert();
  updateAssetSyncChecklist();
  await uploadAssetToDriveFolder(assetKey, '');
}

function updateSignatureSize(val) {
  settings.ttdHeight = Number(val) || 54;
  const lbl = document.getElementById('ttd-size-label');
  if (lbl) lbl.textContent = settings.ttdHeight + 'px';
  saveLocalState();
  renderCapAndSignaturesOnCert();
  scheduleAutoSyncToCloud();
}

// Upload Logo Sekolah, Logo Tut Wuri, dan Cap Sekolah ke Folder "sertifikat PKL"
async function handleLogoUpload(event) {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const resizedPng = await resizeImageFile(file, 420);
    settings.logoBase64 = resizedPng;
    saveLocalState();
    populateSettingsForm();
    renderCertificate(currentCertStudentId);
    updateAssetSyncChecklist();
    await uploadAssetToDriveFolder('logoBase64', resizedPng);
  } catch (err) {
    showToast('Gagal mengunggah logo: ' + err.message, 'error');
  } finally {
    event.target.value = '';
  }
}

async function clearSchoolLogo() {
  settings.logoBase64 = '';
  saveLocalState();
  populateSettingsForm();
  renderCertificate(currentCertStudentId);
  updateAssetSyncChecklist();
  await uploadAssetToDriveFolder('logoBase64', '');
}

async function handleTutwuriUpload(event) {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const resizedPng = await resizeImageFile(file, 360);
    settings.tutwuriBase64 = resizedPng;
    saveLocalState();
    populateSettingsForm();
    renderCertificate(currentCertStudentId);
    updateAssetSyncChecklist();
    await uploadAssetToDriveFolder('tutwuriBase64', resizedPng);
  } catch (err) {
    showToast('Gagal mengganti logo Tut Wuri: ' + err.message, 'error');
  } finally {
    event.target.value = '';
  }
}

async function resetDefaultTutwuri() {
  settings.tutwuriBase64 = DEFAULT_TUTWURI_SVG;
  saveLocalState();
  populateSettingsForm();
  renderCertificate(currentCertStudentId);
  updateAssetSyncChecklist();
  await uploadAssetToDriveFolder('tutwuriBase64', '');
}

function toggleTutwuriSetting(checked) {
  settings.showTutwuri = checked;
  saveLocalState();
  renderCertificate(currentCertStudentId);
  scheduleAutoSyncToCloud();
}

async function handleCapUpload(event) {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const cleanCapPng = await processTransparentImageFile(file, 380);
    settings.capBase64 = cleanCapPng;
    saveLocalState();
    populateSettingsForm();
    renderCertificate(currentCertStudentId);
    updateAssetSyncChecklist();
    await uploadAssetToDriveFolder('capBase64', cleanCapPng);
  } catch (err) {
    showToast('Gagal mengunggah cap sekolah: ' + err.message, 'error');
  } finally {
    event.target.value = '';
  }
}

async function clearSchoolCap() {
  settings.capBase64 = '';
  saveLocalState();
  populateSettingsForm();
  renderCertificate(currentCertStudentId);
  updateAssetSyncChecklist();
  await uploadAssetToDriveFolder('capBase64', '');
}

function updateCapSize(val) {
  settings.capSize = Number(val) || 115;
  const lbl = document.getElementById('set-cap-size-label');
  if (lbl) lbl.textContent = settings.capSize + 'px';
  saveLocalState();
  renderCapAndSignaturesOnCert();
  scheduleAutoSyncToCloud();
}

// ==================== PENGOLAHAN GAMBAR (RESIZE & HAPUS LATAR PUTIH) ====================
function resizeImageFile(file, maxDim = 420) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file'));
    reader.onload = e => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format gambar tidak valid'));
      img.onload = () => {
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          if (w > h) {
            h = Math.round((h * maxDim) / w);
            w = maxDim;
          } else {
            w = Math.round((w * maxDim) / h);
            h = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/png'));
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

function processTransparentImageFile(file, maxDim = 420) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file'));
    reader.onload = e => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format gambar tidak valid'));
      img.onload = () => {
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          if (w > h) {
            h = Math.round((h * maxDim) / w);
            w = maxDim;
          } else {
            w = Math.round((w * maxDim) / h);
            h = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);

        const imgData = ctx.getImageData(0, 0, w, h);
        const px = imgData.data;
        for (let i = 0; i < px.length; i += 4) {
          const r = px[i];
          const g = px[i + 1];
          const b = px[i + 2];
          if (r > 215 && g > 215 && b > 215) {
            px[i + 3] = 0;
          }
        }
        ctx.putImageData(imgData, 0, 0);
        resolve(canvas.toDataURL('image/png'));
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

// ==================== SINKRONISASI GOOGLE SPREADSHEET & FOLDER "sertifikat PKL" ====================
function validateGasUrl(url) {
  if (!url || url.includes('GANTI_DENGAN_ID_DEPLOYMENT_ANDA')) {
    return { valid: false, reason: 'URL Web App Google Apps Script belum diisi.' };
  }
  if (url.includes('/edit') || url.includes('/dev')) {
    return {
      valid: false,
      reason: 'URL salah: Anda menempelkan link editor (/edit). Gunakan URL Web App dari menu Terapkan (Deploy) yang berakhiran /exec.'
    };
  }
  if (!url.startsWith('https://script.google.com/macros/s/') || !url.endsWith('/exec')) {
    return {
      valid: false,
      reason: 'Format URL harus diawali https://script.google.com/macros/s/... dan diakhiri /exec'
    };
  }
  return { valid: true };
}

async function parseGasJsonResponse(res) {
  const rawText = await res.text();
  try {
    return JSON.parse(rawText);
  } catch (e) {
    if (rawText.includes('accounts.google.com') || rawText.includes('ServiceLogin')) {
      throw new Error('Akses Web App masih terkunci. Ubah pengaturan Deploy "Yang memiliki akses" menjadi "Siapa saja (Anyone)".');
    }
    throw new Error('Respons server bukan JSON valid. Pastikan Anda sudah memilih "Versi baru (New version)" saat Deploy.');
  }
}

function injectGasUrlConfigCard() {
  const sheetsTab = document.getElementById('tab-sheets');
  const mainCard = sheetsTab?.querySelector('.bg-white');
  if (!mainCard || document.getElementById('gas-url-config-box')) return;

  const isEmbedded = validateGasUrl(DEFAULT_GAS_WEB_APP_URL).valid;
  const activeUrl = getGasWebAppUrl();

  const box = document.createElement('div');
  box.id = 'gas-url-config-box';
  box.className = 'p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2';
  box.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-2">
      <label for="gas-webapp-url-input" class="block text-xs font-extrabold text-slate-800 uppercase tracking-wider">
        Koneksi Database Cloud & Folder "sertifikat PKL"
      </label>
      ${isEmbedded
        ? '<span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">✓ Terhubung Otomatis Permanen</span>'
        : '<span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-200">Mode Manual</span>'
      }
    </div>
    <div class="flex flex-col sm:flex-row gap-2">
      <input
        type="url"
        id="gas-webapp-url-input"
        placeholder="https://script.google.com/macros/s/.../exec"
        value="${escapeHtml(activeUrl)}"
        ${isEmbedded ? 'readonly' : ''}
        class="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 ${isEmbedded ? 'bg-slate-100 text-slate-600' : 'bg-white'} text-xs sm:text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
      />
      <button
        type="button"
        onclick="${isEmbedded ? 'pullFromGoogleSheets(true)' : 'saveGasWebAppUrlFromInput()'}"
        class="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition shrink-0"
      >
        ${isEmbedded ? 'Segarkan Data Cloud' : 'Hubungkan & Muat Data'}
      </button>
    </div>
    <p class="text-[11px] text-slate-500">
      ${isEmbedded
        ? 'URL Web App sudah tertanam permanen di <code>app.js</code>. Seluruh perangkat otomatis terhubung ke Google Sheets & folder Drive <strong>sertifikat PKL</strong>.'
        : 'Tempel URL deployment Web App dari <code>Code.gs</code> (berakhiran <code>/exec</code>) atau tanamkan di <code>DEFAULT_GAS_WEB_APP_URL</code> pada <code>app.js</code>.'
      }
    </p>
  `;

  mainCard.insertBefore(box, mainCard.children[1]);
}

async function saveGasWebAppUrlFromInput() {
  const input = document.getElementById('gas-webapp-url-input');
  if (!input) return;
  const val = input.value.trim();
  const check = validateGasUrl(val);
  if (!check.valid) {
    showToast(check.reason, 'error');
    input.focus();
    return;
  }
  localStorage.setItem(STORAGE_KEYS.GAS_URL, val);
  showToast('URL Web App valid. Mengambil data & gambar dari folder "sertifikat PKL"...', 'info');
  await pullFromGoogleSheets(true);
}

function ensureGasUrlConfigured() {
  const url = getGasWebAppUrl();
  const check = validateGasUrl(url);
  if (!check.valid) {
    switchTab('sheets');
    const input = document.getElementById('gas-webapp-url-input');
    if (input) input.focus();
    showToast(check.reason, 'error');
    return '';
  }
  return url;
}

function openDriveCertFolder() {
  if (settings.driveFolderUrl) {
    window.open(settings.driveFolderUrl, '_blank');
  } else {
    window.open('https://drive.google.com/drive/search?q=sertifikat%20PKL', '_blank');
  }
}

function openDrivePhotoFolder() {
  if (settings.photoFolderUrl) {
    window.open(settings.photoFolderUrl, '_blank');
  } else if (settings.photoFolderId) {
    window.open('https://drive.google.com/drive/folders/' + settings.photoFolderId, '_blank');
  } else if (settings.driveFolderUrl) {
    window.open(settings.driveFolderUrl, '_blank');
  } else {
    window.open('https://drive.google.com/drive/folders/1M_eU9qZEGgbVyk8FmhzexiJP2h-2Ky_t', '_blank');
  }
}

function updateAssetSyncChecklist() {
  const setStatus = (id, hasData, fallbackText = 'Belum diunggah') => {
    const el = document.getElementById(id);
    if (!el) return;
    if (hasData) {
      el.innerHTML = '<span class="text-emerald-700 font-bold">✓ Tersedia & Siap</span>';
    } else {
      el.innerHTML = `<span class="text-slate-400">${fallbackText}</span>`;
    }
  };

  setStatus('status-asset-logo', Boolean(settings.logoBase64));
  setStatus('status-asset-tutwuri', Boolean(settings.tutwuriBase64), 'Bawaan');
  setStatus('status-asset-cap', Boolean(settings.capBase64));
  setStatus('status-asset-ttd1', Boolean(settings.ttdKepsekBase64));
  setStatus('status-asset-ttd2', Boolean(settings.ttdSigner2Base64));
}

async function uploadAssetToDriveFolder(assetKey, dataUrl) {
  const gasUrl = getGasWebAppUrl();
  if (!validateGasUrl(gasUrl).valid) {
    showToast('Tersimpan lokal. Tempel URL Web App (/exec) di tab Spreadsheet & Drive agar masuk ke folder "sertifikat PKL".', 'info');
    return false;
  }

  // Jangan kirim SVG UTF-8 bawaan sebagai file upload
  if (dataUrl && !dataUrl.includes(';base64,')) {
    return true;
  }

  setCloudSyncIndicator('saving', 'Menyimpan gambar ke folder sertifikat PKL...');

  try {
    const res = await fetch(gasUrl, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'uploadAsset',
        assetKey: assetKey,
        dataUrl: dataUrl
      })
    });

    const json = await parseGasJsonResponse(res);
    if (json.status === 'success') {
      if (json.folderUrl) {
        settings.driveFolderUrl = json.folderUrl;
        saveLocalState();
      }
      setCloudSyncIndicator('saved', 'Tersimpan di folder sertifikat PKL');
      showToast(dataUrl ? 'Gambar tersimpan di folder Google Drive "sertifikat PKL"!' : 'Gambar dihapus dari folder Drive.', 'success');
      return true;
    } else {
      throw new Error(json.message || 'Gagal unggah aset');
    }
  } catch (err) {
    setCloudSyncIndicator('error', 'Gagal unggah ke Drive');
    showToast('Gagal menyimpan gambar ke Drive: ' + err.message, 'error');
    return false;
  }
}

async function upsertStudentToGoogleSheets(student, allowClearFoto = false) {
  const gasUrl = getGasWebAppUrl();
  if (!validateGasUrl(gasUrl).valid) {
    return { ok: false, skipped: true, message: 'URL Web App belum dikonfigurasi.' };
  }

  setCloudSyncIndicator('saving', 'Menyimpan data peserta ke Database...');
  try {
    const cleanStudent = Object.assign({}, student);
    delete cleanStudent.fotoBase64;
    delete cleanStudent._lastPhotoSheetUpdated;
    if (allowClearFoto) {
      cleanStudent._allowClearFoto = true;
    }

    const res = await fetch(gasUrl, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'upsertStudent',
        student: cleanStudent
      })
    });

    const json = await parseGasJsonResponse(res);
    if (json.status === 'success') {
      if (json.spreadsheetUrl) {
        settings.spreadsheetUrl = json.spreadsheetUrl;
        saveLocalState();
      }
      updateLastSyncTimestamp();
      setCloudSyncIndicator('saved', 'Data peserta tersimpan');
      return { ok: true, data: json };
    }
    throw new Error(json.message || 'Gagal menyimpan data peserta ke Database.');
  } catch (err) {
    setCloudSyncIndicator('error', 'Gagal simpan ke Database');
    return { ok: false, skipped: false, message: err.message };
  }
}

async function upsertStudentsBatchToGoogleSheets(studentList) {
  const gasUrl = getGasWebAppUrl();
  if (!validateGasUrl(gasUrl).valid) {
    return { ok: false, skipped: true, message: 'URL Web App belum dikonfigurasi.' };
  }

  setCloudSyncIndicator('saving', 'Menyimpan hasil impor ke Database...');
  try {
    const cleanList = studentList.map(s => {
      const copy = Object.assign({}, s);
      delete copy.fotoBase64;
      delete copy._lastPhotoSheetUpdated;
      return copy;
    });

    const res = await fetch(gasUrl, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'upsertStudents',
        students: cleanList
      })
    });

    const json = await parseGasJsonResponse(res);
    if (json.status === 'success') {
      if (json.spreadsheetUrl) {
        settings.spreadsheetUrl = json.spreadsheetUrl;
        saveLocalState();
      }
      updateLastSyncTimestamp();
      setCloudSyncIndicator('saved', 'Data impor tersimpan');
      return { ok: true, data: json };
    }
    throw new Error(json.message || 'Gagal menyimpan data impor ke Database.');
  } catch (err) {
    setCloudSyncIndicator('error', 'Gagal simpan impor');
    return { ok: false, skipped: false, message: err.message };
  }
}

async function deleteStudentFromGoogleSheets(student) {
  const gasUrl = getGasWebAppUrl();
  if (!validateGasUrl(gasUrl).valid) {
    return { ok: false, skipped: true, message: 'URL Web App belum dikonfigurasi.' };
  }

  setCloudSyncIndicator('saving', 'Menghapus peserta dari Database...');
  try {
    const res = await fetch(gasUrl, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'deleteStudent',
        studentId: student.id,
        nis: student.nis
      })
    });

    const json = await parseGasJsonResponse(res);
    if (json.status === 'success') {
      updateLastSyncTimestamp();
      setCloudSyncIndicator('saved', 'Tersinkronisasi');
      return { ok: true, data: json };
    }
    throw new Error(json.message || 'Gagal menghapus data di Database.');
  } catch (err) {
    setCloudSyncIndicator('error', 'Gagal hapus di Database');
    return { ok: false, skipped: false, message: err.message };
  }
}

function scheduleAutoSyncToCloud() {
  if (!validateGasUrl(getGasWebAppUrl()).valid) return;
  setCloudSyncIndicator('saving', 'Menyinkronkan ke Cloud...');
  clearTimeout(autoSaveTimer);
  autoSaveTimer = setTimeout(() => {
    pushToGoogleSheets(false);
  }, 1500);
}

async function pushToGoogleSheets(manual = false) {
  const gasUrl = manual ? ensureGasUrlConfigured() : getGasWebAppUrl();
  if (!validateGasUrl(gasUrl).valid) return;

  // Jangan menimpa cloud otomatis jika data awal belum pernah sukses dimuat dari cloud
  if (!manual && !hasLoadedFromCloud) {
    setCloudSyncIndicator('error', 'Menunggu sinkronisasi awal Cloud');
    return;
  }

  // Jangan kirim array kosong ke cloud tanpa aksi hapus massal yang disengaja
  if (students.length === 0 && !allowEmptyCloudSync) {
    setCloudSyncIndicator('error', 'Sinkronisasi kosong dibatalkan');
    if (manual) {
      showToast('Daftar peserta kosong. Sinkronisasi dibatalkan agar data di Google Sheets tidak ikut terhapus.', 'error');
    }
    return;
  }

  setCloudSyncIndicator('saving', 'Menyimpan ke Sheets & folder sertifikat PKL...');

  try {
    let failedPhotoUploads = 0;
    let failedAssetUploads = 0;

    // 1. Jika klik manual, unggah satu per satu aset gambar Base64 yang aktif ke folder Drive
    if (manual) {
      const assetKeys = ['logoBase64', 'tutwuriBase64', 'capBase64', 'ttdKepsekBase64', 'ttdSigner2Base64'];
      for (const key of assetKeys) {
        const val = settings[key];
        let payloadDataUrl = '';

        if (typeof val === 'string' && val.includes(';base64,')) {
          payloadDataUrl = val;
        } else if (!val || (key === 'tutwuriBase64' && val === DEFAULT_TUTWURI_SVG)) {
          payloadDataUrl = '';
        } else {
          continue;
        }

        try {
          const assetRes = await fetch(gasUrl, {
            method: 'POST',
            redirect: 'follow',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({
              action: 'uploadAsset',
              assetKey: key,
              dataUrl: payloadDataUrl
            })
          });
          const assetJson = await parseGasJsonResponse(assetRes);
          if (assetJson.status !== 'success') {
            failedAssetUploads++;
            console.warn('Gagal sinkronisasi aset ' + key + ':', assetJson.message);
          }
        } catch (assetErr) {
          failedAssetUploads++;
          console.warn('Gagal sinkronisasi aset ' + key + ':', assetErr);
        }
      }

      // Unggah foto baru/pengganti atau penghapusan foto yang benar-benar tertunda
      for (const s of students) {
        const sId = String(s.id);
        const cachedPhoto = studentPhotoBase64Cache[sId];
        if (pendingPhotoDeleteIds.has(sId)) {
          const ok = await uploadStudentPhotoToDrive(s, '', s.fotoUrl || '');
          if (!ok) failedPhotoUploads++;
        } else if (pendingPhotoIds.has(sId) && cachedPhoto) {
          const ok = await uploadStudentPhotoToDrive(s, cachedPhoto, s.fotoUrl || '');
          if (!ok) failedPhotoUploads++;
        } else if (cachedPhoto && !s.fotoUrl) {
          const ok = await uploadStudentPhotoToDrive(s, cachedPhoto, s.fotoUrl || '');
          if (!ok) failedPhotoUploads++;
        }
      }
    }

    // 2. Kirim data peserta & pengaturan teks (tanpa payload Base64 raksasa agar ringan & cepat)
    const textOnlySettings = Object.assign({}, settings);
    delete textOnlySettings.logoBase64;
    delete textOnlySettings.tutwuriBase64;
    delete textOnlySettings.capBase64;
    delete textOnlySettings.ttdKepsekBase64;
    delete textOnlySettings.ttdSigner2Base64;

    const cleanStudents = students.map(s => {
      const copy = Object.assign({}, s);
      delete copy.fotoBase64;
      delete copy._lastPhotoSheetUpdated;
      return copy;
    });

    const res = await fetch(gasUrl, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'syncAll',
        students: cleanStudents,
        settings: textOnlySettings,
        allowEmpty: allowEmptyCloudSync
      })
    });

    const json = await parseGasJsonResponse(res);
    if (json.status === 'success') {
      if (json.folderInfo) {
        if (json.folderInfo.id) settings.driveFolderId = json.folderInfo.id;
        if (json.folderInfo.url) settings.driveFolderUrl = json.folderInfo.url;
        if (json.folderInfo.name) settings.driveFolderName = json.folderInfo.name;
        if (json.folderInfo.photoFolderId) settings.photoFolderId = json.folderInfo.photoFolderId;
        if (json.folderInfo.photoFolderName) settings.photoFolderName = json.folderInfo.photoFolderName;
        if (json.folderInfo.photoFolderUrl) settings.photoFolderUrl = json.folderInfo.photoFolderUrl;
      }
      if (json.spreadsheetUrl) {
        settings.spreadsheetUrl = json.spreadsheetUrl;
      }
      hasLoadedFromCloud = true;
      allowEmptyCloudSync = false;
      saveLocalState();
      updateLastSyncTimestamp();
      if (failedPhotoUploads > 0 || failedAssetUploads > 0) {
        setCloudSyncIndicator('error', 'Sebagian gambar gagal sinkron');
        if (manual) {
          showToast(
            `Data peserta tersimpan di Google Sheets, tetapi ${failedPhotoUploads} foto & ${failedAssetUploads} aset gagal diunggah ke Drive.`,
            'error'
          );
        }
      } else {
        setCloudSyncIndicator('saved', 'Tersimpan otomatis');
        if (manual) {
          showToast('Seluruh data & gambar berhasil disimpan ke folder "sertifikat PKL"!', 'success');
        }
      }
    } else {
      throw new Error(json.message || 'Gagal sinkronisasi');
    }
  } catch (err) {
    setCloudSyncIndicator('error', 'Gagal sinkronisasi');
    showToast('Gagal menyimpan ke Database: ' + err.message, 'error');
  }
}

async function pullFromGoogleSheets(manual = false) {
  const gasUrl = manual ? ensureGasUrlConfigured() : getGasWebAppUrl();
  if (!validateGasUrl(gasUrl).valid) return;

  setCloudSyncIndicator('saving', 'Memuat dari folder sertifikat PKL...');

  try {
    const res = await fetch(gasUrl, {
      method: 'GET',
      redirect: 'follow'
    });
    const json = await parseGasJsonResponse(res);

    if (json.status === 'success') {
      if (Array.isArray(json.students)) {
        const cloudEmptyWhileLocalHasData = json.students.length === 0 && students.length > 0;
        if (cloudEmptyWhileLocalHasData && !manual) {
          showToast('Google Sheets masih kosong. Data lokal dipertahankan—klik "Simpan Semua ke Cloud" untuk mengunggah data lama.', 'info');
          setCloudSyncIndicator('error', 'Sheets kosong (data lokal aman)');
          return;
        }
        if (cloudEmptyWhileLocalHasData && manual) {
          const replaceOk = confirm('Data di Google Sheets kosong, sedangkan di perangkat ini masih ada ' + students.length + ' peserta. Tetap kosongkan data lokal?');
          if (!replaceOk) {
            return;
          }
        }
        students = json.students.map(s => {
          const item = calculateStudentMetrics(s);
          const sId = String(item.id);
          if (pendingPhotoDeleteIds.has(sId)) {
            item.fotoUrl = '';
          }
          return item;
        });
        hasLoadedFromCloud = true;
      }

      if (json.settings && typeof json.settings === 'object') {
        settings = Object.assign({}, settings, json.settings);

        const assetKeys = ['logoBase64', 'tutwuriBase64', 'capBase64', 'ttdKepsekBase64', 'ttdSigner2Base64'];
        assetKeys.forEach(key => {
          if (Object.prototype.hasOwnProperty.call(json.settings, key)) {
            const val = json.settings[key] || '';
            settings[key] = (key === 'tutwuriBase64')
              ? (val || DEFAULT_TUTWURI_SVG)
              : val;
          }
        });
      }

      // Bersihkan cache foto RAM lama kecuali foto yang masih menunggu upload/hapus offline
      Object.keys(studentPhotoBase64Cache).forEach(id => {
        if (!pendingPhotoIds.has(String(id))) {
          delete studentPhotoBase64Cache[id];
        }
      });
      if (json.spreadsheetUrl) {
        settings.spreadsheetUrl = json.spreadsheetUrl;
      }
      if (json.folderInfo) {
        if (json.folderInfo.id) settings.driveFolderId = json.folderInfo.id;
        if (json.folderInfo.url) settings.driveFolderUrl = json.folderInfo.url;
        if (json.folderInfo.name) settings.driveFolderName = json.folderInfo.name;
        if (json.folderInfo.photoFolderId) settings.photoFolderId = json.folderInfo.photoFolderId;
        if (json.folderInfo.photoFolderName) settings.photoFolderName = json.folderInfo.photoFolderName;
        if (json.folderInfo.photoFolderUrl) settings.photoFolderUrl = json.folderInfo.photoFolderUrl;
      }

      saveLocalState();
      populateSettingsForm();
      refreshAllViews();
      updateLastSyncTimestamp();
      setCloudSyncIndicator('saved', 'Tersinkronisasi');

      if (manual) {
        showToast('Data & gambar dari folder "sertifikat PKL" berhasil dimuat!', 'success');
      }
    } else {
      throw new Error(json.message || 'Gagal memuat data');
    }
  } catch (err) {
    setCloudSyncIndicator('error', 'Mode Offline / Lokal');
    if (manual) {
      showToast('Gagal memuat dari Cloud: ' + err.message, 'error');
    }
  }
}

function setCloudSyncIndicator(state, text) {
  const pill = document.getElementById('autosave-status-pill');
  const txt = document.getElementById('autosave-status-text');
  if (!pill || !txt) return;

  txt.textContent = text;
  if (state === 'saving') {
    pill.className = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200 shrink-0';
  } else if (state === 'error') {
    pill.className = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200 shrink-0';
  } else {
    pill.className = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0';
  }
}

function updateLastSyncTimestamp() {
  const el = document.getElementById('gs-last-sync');
  if (el) {
    const now = new Date();
    el.textContent = now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) + ' WIB';
  }
}

// ==================== PENGATURAN SEKOLAH & NARASI ====================
function populateSettingsForm() {
  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.value = val ?? '';
  };

  setVal('set-instansi', settings.instansi);
  setVal('set-school-name', settings.schoolName);
  setVal('set-school-address', settings.schoolAddress);
  setVal('set-cert-prefix', settings.certPrefix);
  setVal('set-app-url', settings.appUrl);
  setVal('set-tgl-mulai', settings.tglMulai);
  setVal('set-tgl-selesai', settings.tglSelesai);
  setVal('set-cert-narasi', settings.certNarasi || DEFAULT_NARASI);

  setVal('set-city-date', settings.cityDate);
  setVal('set-kepsek-name', settings.kepsekName);
  setVal('set-kepsek-nip', settings.kepsekNip);
  setVal('set-signer2-role', settings.signer2Role);
  setVal('set-signer2-name', settings.signer2Name);
  setVal('set-signer2-nip', settings.signer2Nip);

  setVal('set-w-industri', settings.weightIndustri);
  setVal('set-w-laporan', settings.weightLaporan);
  setVal('set-w-sidang', settings.weightSidang);
  setVal('set-min-sb', settings.minSangatBaik);
  setVal('set-min-b', settings.minBaik);
  setVal('set-min-c', settings.minCukup);
  setVal('set-admin-password', settings.adminPassword);

  const tutChk = document.getElementById('set-tutwuri-enabled');
  if (tutChk) tutChk.checked = settings.showTutwuri !== false;

  const tutPrev = document.getElementById('set-tutwuri-preview');
  if (tutPrev) tutPrev.src = settings.tutwuriBase64 || DEFAULT_TUTWURI_SVG;

  const logoPrev = document.getElementById('set-logo-preview');
  const logoEmpty = document.getElementById('set-logo-empty');
  if (logoPrev && logoEmpty) {
    if (settings.logoBase64) {
      logoPrev.src = settings.logoBase64;
      logoPrev.classList.remove('hidden');
      logoEmpty.classList.add('hidden');
    } else {
      logoPrev.classList.add('hidden');
      logoEmpty.classList.remove('hidden');
    }
  }

  const capPrev = document.getElementById('set-cap-preview');
  const capEmpty = document.getElementById('set-cap-empty');
  const capSlider = document.getElementById('set-cap-size');
  const capLabel = document.getElementById('set-cap-size-label');
  if (capSlider) capSlider.value = settings.capSize || 115;
  if (capLabel) capLabel.textContent = (settings.capSize || 115) + 'px';
  if (capPrev && capEmpty) {
    if (settings.capBase64) {
      capPrev.src = settings.capBase64;
      capPrev.classList.remove('hidden');
      capEmpty.classList.add('hidden');
    } else {
      capPrev.classList.add('hidden');
      capEmpty.classList.remove('hidden');
    }
  }

  updateNarasiPreview();
}

function autoSaveSettingsField() {
  readSettingsInputsIntoState();
  saveLocalState();
  applySchoolBranding();
  updateNarasiPreview();
  recalculateAllStudents();
  renderCertificate(currentCertStudentId);
  scheduleAutoSyncToCloud();
}

function saveAppSettings(event) {
  event.preventDefault();
  clearTimeout(autoSaveTimer);
  readSettingsInputsIntoState();
  saveLocalState();
  refreshAllViews();
  pushToGoogleSheets(false);
  showToast('Pengaturan sekolah & penilaian berhasil disimpan!', 'success');
}

function readSettingsInputsIntoState() {
  const getVal = id => document.getElementById(id)?.value ?? '';
  settings.instansi = getVal('set-instansi');
  settings.schoolName = getVal('set-school-name');
  settings.schoolAddress = getVal('set-school-address');
  settings.certPrefix = getVal('set-cert-prefix');
  const appUrlEl = document.getElementById('set-app-url');
  if (appUrlEl) settings.appUrl = appUrlEl.value;
  settings.tglMulai = getVal('set-tgl-mulai');
  settings.tglSelesai = getVal('set-tgl-selesai');
  settings.certNarasi = getVal('set-cert-narasi') || DEFAULT_NARASI;

  settings.cityDate = getVal('set-city-date');
  settings.kepsekName = getVal('set-kepsek-name');
  settings.kepsekNip = getVal('set-kepsek-nip');
  settings.signer2Role = getVal('set-signer2-role');
  settings.signer2Name = getVal('set-signer2-name');
  settings.signer2Nip = getVal('set-signer2-nip');

  settings.weightIndustri = numOrDefault(getVal('set-w-industri'), 50);
  settings.weightLaporan = numOrDefault(getVal('set-w-laporan'), 25);
  settings.weightSidang = numOrDefault(getVal('set-w-sidang'), 25);
  settings.minSangatBaik = numOrDefault(getVal('set-min-sb'), 90);
  settings.minBaik = numOrDefault(getVal('set-min-b'), 80);
  settings.minCukup = numOrDefault(getVal('set-min-c'), 70);

  // SESUDAH
  const newPwd = getVal('set-admin-password').trim();
  if (newPwd !== '') {
    settings.adminPassword = newPwd;
  }
}

function insertNarasiTag(tag) {
  const textarea = document.getElementById('set-cert-narasi');
  if (!textarea) return;
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const text = textarea.value;
  textarea.value = text.substring(0, start) + tag + text.substring(end);
  textarea.focus();
  textarea.selectionStart = textarea.selectionEnd = start + tag.length;
  autoSaveSettingsField();
}

function resetDefaultNarasi() {
  const textarea = document.getElementById('set-cert-narasi');
  if (textarea) {
    textarea.value = DEFAULT_NARASI;
    autoSaveSettingsField();
  }
}

function buildNarasiHtml(template, student) {
  const sample = student || students[0] || {
    jurusan: 'Rekayasa Perangkat Lunak',
    perusahaan: 'Kantor BLK Darul Muminin'
  };
  const safeTemplate = escapeHtml(template || DEFAULT_NARASI);
  return safeTemplate
    .replace(/\{sekolah\}/gi, `<strong>${escapeHtml(settings.schoolName || '')}</strong>`)
    .replace(/\{jurusan\}/gi, `<strong>${escapeHtml(sample.jurusan || '-')}</strong>`)
    .replace(/\{perusahaan\}/gi, `<strong>${escapeHtml(sample.perusahaan || '-')}</strong>`)
    .replace(/\{tgl_mulai\}/gi, `<strong>${escapeHtml(formatTanggalIndo(settings.tglMulai))}</strong>`)
    .replace(/\{tgl_selesai\}/gi, `<strong>${escapeHtml(formatTanggalIndo(settings.tglSelesai))}</strong>`);
}

function buildNarasiText(template, student) {
  const sample = student || students[0] || {
    jurusan: 'Rekayasa Perangkat Lunak',
    perusahaan: 'Kantor BLK Darul Muminin'
  };
  return String(template || DEFAULT_NARASI)
    .replace(/\{sekolah\}/gi, settings.schoolName || '')
    .replace(/\{jurusan\}/gi, sample.jurusan || '-')
    .replace(/\{perusahaan\}/gi, sample.perusahaan || '-')
    .replace(/\{tgl_mulai\}/gi, formatTanggalIndo(settings.tglMulai))
    .replace(/\{tgl_selesai\}/gi, formatTanggalIndo(settings.tglSelesai));
}

function updateNarasiPreview() {
  const el = document.getElementById('settings-narasi-preview');
  if (el) {
    el.textContent = 'Pratinjau: "' + buildNarasiText(settings.certNarasi, students[0]) + '"';
  }
}

// ==================== MODAL BLANGKO FORMAT PENILAIAN ====================
function openAssessmentFormatModal() {
  const modal = document.getElementById('assessment-format-modal');
  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

function closeAssessmentFormatModal() {
  const modal = document.getElementById('assessment-format-modal');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

function downloadAssessmentExcel() {
  if (typeof XLSX === 'undefined') return;
  const wb = XLSX.utils.book_new();

  const wInd = numOrDefault(settings.weightIndustri, 50);
  const wLap = numOrDefault(settings.weightLaporan, 25);
  const wSid = numOrDefault(settings.weightSidang, 25);
  const totalW = wInd + wLap + wSid;

  const sheetIndividu = [
    ['BLANGKO PENILAIAN PRAKTIK KERJA LAPANGAN (PKL)'],
    [settings.schoolName || 'SMK SANTANA 2 CIBATU'],
    [],
    ['Nama Peserta', ': ...........................................', 'NIS', ': ............................'],
    ['Kompetensi Keahlian', ': ...........................................', 'Tempat PKL', ': ............................'],
    [],
    ['NO', 'ASPEK & KOMPONEN PENILAIAN', 'SKOR (0-100)', 'KETERANGAN'],
    ['A', 'ASPEK INDUSTRI / DU-DI', '', ''],
    ['1', 'Disiplin kerja', '', ''],
    ['2', 'Kemajuan dan motivasi kerja', '', ''],
    ['3', 'Kualitas kerja', '', ''],
    ['4', 'Inisiatif kerja dan keaktifan kerja', '', ''],
    ['5', 'Perilaku / Etika kerja', '', ''],
    ['', 'RATA-RATA NILAI INDUSTRI (A)', { f: 'AVERAGE(C9:C13)' }, 'Bobot ' + wInd + '%'],
    [],
    ['B', 'ASPEK LAPORAN PKL', '', ''],
    ['1', 'Sistematika penulisan laporan', '', ''],
    ['2', 'Penggunaan bahasa Indonesia', '', ''],
    ['3', 'Kelengkapan lampiran', '', ''],
    ['4', 'Diketik dan dijilid rapi', '', ''],
    ['', 'RATA-RATA NILAI LAPORAN (B)', { f: 'AVERAGE(C17:C20)' }, 'Bobot ' + wLap + '%'],
    [],
    ['C', 'ASPEK SIDANG / UJIAN PKL', '', ''],
    ['1', 'Sikap saat presentasi', '', ''],
    ['2', 'Penguasaan teori kejuruan', '', ''],
    ['3', 'Penguasaan praktik kerja', '', ''],
    ['4', 'Kemampuan mengemukakan pendapat', '', ''],
    ['', 'RATA-RATA NILAI SIDANG (C)', { f: 'AVERAGE(C24:C27)' }, 'Bobot ' + wSid + '%'],
    [],
    ['', 'NILAI AKHIR PKL', totalW > 0 ? { f: `((C14*${wInd})+(C21*${wLap})+(C28*${wSid}))/${totalW}` } : 0, 'Skala 0 - 100']
  ];

  const ws1 = XLSX.utils.aoa_to_sheet(sheetIndividu);
  ws1['!cols'] = [{ wch: 6 }, { wch: 42 }, { wch: 16 }, { wch: 24 }];
  XLSX.utils.book_append_sheet(wb, ws1, 'Blangko_Individu');
  XLSX.writeFile(wb, 'Blangko_Penilaian_PKL_Otomatis.xlsx');
  closeAssessmentFormatModal();
}

function downloadAssessmentPDF() {
  if (!window.jspdf) {
    showToast('Library PDF (jsPDF) belum termuat. Muat ulang halaman.', 'error');
    return;
  }
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('LEMBAR PENILAIAN PRAKTIK KERJA LAPANGAN (PKL)', 105, 18, { align: 'center' });
  doc.setFontSize(11);
  doc.text(String(settings.schoolName || 'SMK SANTANA 2 CIBATU').toUpperCase(), 105, 24, { align: 'center' });

  doc.setLineWidth(0.5);
  doc.line(15, 28, 195, 28);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text('Nama Peserta           : ........................................................................', 15, 36);
  doc.text('NIS                           : ........................................................................', 15, 42);
  doc.text('Kompetensi Keahlian : ........................................................................', 15, 48);
  doc.text('Tempat PKL / DU-DI  : ........................................................................', 15, 54);

  const items = [
    ['A. ASPEK PENILAIAN INDUSTRI / DU-DI (Bobot ' + settings.weightIndustri + '%)', ''],
    ['1. Disiplin kerja', ''],
    ['2. Kemajuan dan motivasi kerja', ''],
    ['3. Kualitas kerja', ''],
    ['4. Inisiatif kerja dan keaktifan kerja', ''],
    ['5. Perilaku / Etika kerja', ''],
    ['Rata-rata Nilai Industri (A)', ''],
    ['B. ASPEK PENILAIAN LAPORAN PKL (Bobot ' + settings.weightLaporan + '%)', ''],
    ['1. Sistematika penulisan laporan', ''],
    ['2. Penggunaan bahasa Indonesia', ''],
    ['3. Kelengkapan lampiran', ''],
    ['4. Diketik dan dijilid rapi', ''],
    ['Rata-rata Nilai Laporan (B)', ''],
    ['C. ASPEK PENILAIAN SIDANG PKL (Bobot ' + settings.weightSidang + '%)', ''],
    ['1. Sikap saat presentasi', ''],
    ['2. Penguasaan teori kejuruan', ''],
    ['3. Penguasaan praktik kerja', ''],
    ['4. Kemampuan mengemukakan pendapat', ''],
    ['Rata-rata Nilai Sidang (C)', ''],
    ['NILAI AKHIR & PREDIKAT KELULUSAN', '']
  ];

  let y = 64;
  items.forEach(row => {
    const isHeader = row[0].startsWith('A.') || row[0].startsWith('B.') || row[0].startsWith('C.') || row[0].startsWith('NILAI AKHIR');
    const isAvg = row[0].startsWith('Rata-rata');
    doc.setFont('helvetica', (isHeader || isAvg) ? 'bold' : 'normal');
    doc.rect(15, y - 5, 145, 7);
    doc.rect(160, y - 5, 35, 7);
    doc.text(row[0], 18, y);
    y += 7;
  });

  doc.setFont('helvetica', 'normal');
  doc.text(settings.cityDate || 'Garut, ........................ 2026', 135, y + 12);
  doc.text('Pembimbing / Penguji,', 135, y + 18);
  doc.text('( ........................................... )', 135, y + 38);

  doc.save('Blangko_Penilaian_PKL_A4.pdf');
  closeAssessmentFormatModal();
}

// ==================== HELPER FORMAT TANGGAL, ESCAPE & TOAST ====================
function numOrDefault(val, fallback) {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string') {
    const trimmed = val.trim().replace(',', '.');
    if (trimmed === '') return fallback;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  const parsed = Number(val);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function formatTanggalIndo(dateStr) {
  if (!dateStr) return '-';
  const text = String(dateStr).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    return text;
  }
  const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  const parts = text.split('-');
  const y = parts[0];
  const m = months[parseInt(parts[1], 10) - 1] || parts[1];
  const d = String(parseInt(parts[2], 10)).padStart(2, '0');
  return `${d} ${m} ${y}`;
}

function formatTTL(tempat, tgl) {
  const t = String(tempat || '').trim();
  const d = tgl ? formatTanggalIndo(tgl) : '';
  if (t && d && d !== '-') return `${t}, ${d}`;
  if (t) return t;
  if (d && d !== '-') return d;
  return '-';
}

// ==================== PAS FOTO PESERTA PKL 3x4 CM (UPLOAD, CROP & SINKRON DRIVE) ====================
function getStudentPhotoSrc(student) {
  if (!student) return '';
  if (studentPhotoBase64Cache[student.id]) {
    return studentPhotoBase64Cache[student.id];
  }
  if (student.fotoBase64 && String(student.fotoBase64).startsWith('data:image/')) {
    return student.fotoBase64;
  }
  return String(student.fotoUrl || '').trim();
}

function extractDriveFileId(url) {
  const str = String(url || '').trim();
  if (!str) return '';
  const matchD = str.match(/\/d\/([a-zA-Z0-9_-]+)/);
  if (matchD && matchD[1]) return matchD[1];
  const matchId = str.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (matchId && matchId[1]) return matchId[1];
  return '';
}

/**
 * Otomatis crop & resize pas foto ke rasio tepat 3:4 (300x400 px, fokus area atas/wajah)
 */
function processStudentPhoto3x4(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file foto'));
    reader.onload = e => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format gambar tidak didukung'));
      img.onload = () => {
        const targetW = 300;
        const targetH = 400;
        const targetRatio = targetW / targetH; // 0.75 (3:4)
        const srcRatio = img.width / img.height;

        let sx = 0;
        let sy = 0;
        let sw = img.width;
        let sh = img.height;

        if (srcRatio > targetRatio) {
          // Gambar terlalu lebar: potong kiri-kanan secara simetris
          sw = img.height * targetRatio;
          sx = (img.width - sw) / 2;
        } else {
          // Gambar terlalu tinggi: prioritaskan bagian atas agar kepala tidak terpotong
          sh = img.width / targetRatio;
          sy = Math.max(0, (img.height - sh) * 0.15);
        }

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);

        resolve(canvas.toDataURL('image/jpeg', 0.88));
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

function updateModalPhotoUI(src, statusText) {
  const prevImg = document.getElementById('f-foto-preview');
  const emptyEl = document.getElementById('f-foto-empty');
  const statusEl = document.getElementById('f-foto-status');

  if (prevImg && emptyEl) {
    if (src) {
      prevImg.referrerPolicy = 'no-referrer';
      prevImg.src = src;
      prevImg.classList.remove('hidden');
      emptyEl.classList.add('hidden');
    } else {
      prevImg.removeAttribute('src');
      prevImg.classList.add('hidden');
      emptyEl.classList.remove('hidden');
    }
  }
  if (statusEl && statusText) {
    statusEl.textContent = statusText;
  }
}

async function handleModalStudentPhotoChange(event) {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const croppedBase64 = await processStudentPhoto3x4(file);
    modalPendingPhotoBase64 = croppedBase64;
    updateModalPhotoUI(
      croppedBase64,
      'Foto 3×4 siap disimpan. Klik "Simpan Data Peserta" untuk mengunggah ke Google Drive & database.'
    );
  } catch (err) {
    showToast('Gagal memproses pas foto: ' + err.message, 'error');
  } finally {
    event.target.value = '';
  }
}

function clearModalStudentPhoto() {
  modalPendingPhotoBase64 = '';
  const input = document.getElementById('f-foto-input');
  if (input) input.value = '';
  updateModalPhotoUI(
    '',
    'Foto akan dihapus saat Anda menekan tombol "Simpan Data Peserta".'
  );
}

function triggerQuickStudentPhotoUpload(studentId) {
  quickPhotoTargetStudentId = studentId;
  const input = document.getElementById('quick-student-photo-input');
  if (input) {
    input.value = '';
    input.click();
  }
}

async function handleQuickStudentPhotoUpload(event) {
  const file = event.target.files[0];
  if (!file || !quickPhotoTargetStudentId) return;

  const student = students.find(s => s.id === quickPhotoTargetStudentId);
  if (!student) return;

  try {
    const croppedBase64 = await processStudentPhoto3x4(file);
    pendingPhotoDeleteIds.delete(String(student.id));
    studentPhotoBase64Cache[student.id] = croppedBase64;
    pendingPhotoIds.add(String(student.id));

    renderStudentList();
    if (currentCertStudentId === student.id) {
      renderCertStudentPhoto(student);
    }

    const oldFotoUrl = student.fotoUrl || '';
    const ok = await uploadStudentPhotoToDrive(student, croppedBase64, oldFotoUrl);
    if (ok) {
      const sheetUpdated = student._lastPhotoSheetUpdated;
      delete student._lastPhotoSheetUpdated;
      saveLocalState();
      renderStudentList();
      if (currentCertStudentId === student.id) {
        renderCertStudentPhoto(student);
      }
      if (sheetUpdated === false) {
        const upRes = await upsertStudentToGoogleSheets(student, false);
        if (!upRes.ok && !upRes.skipped) {
          showToast('Foto tersimpan di Drive, tapi baris peserta gagal masuk Database: ' + upRes.message, 'error');
        }
      }
    }
  } catch (err) {
    showToast('Gagal mengunggah pas foto peserta: ' + err.message, 'error');
  } finally {
    event.target.value = '';
    quickPhotoTargetStudentId = null;
  }
}

function renderCertStudentPhoto(student) {
  const imgEl = document.getElementById('cert-student-photo');
  const placeholderEl = document.getElementById('cert-student-photo-placeholder');
  if (!imgEl || !placeholderEl) return;

  const src = getStudentPhotoSrc(student);
  imgEl.onerror = null;

  if (src) {
    imgEl.referrerPolicy = 'no-referrer';
    imgEl.src = src;
    imgEl.classList.remove('hidden');
    placeholderEl.classList.add('hidden');

    // Jika URL Drive gagal dimuat langsung oleh browser, otomatis fallback lewat Base64 GAS
    if (!src.startsWith('data:') && student && student.id) {
      imgEl.onerror = async () => {
        imgEl.onerror = null;
        const base64Fallback = await fetchStudentPhotoBase64FromGas(student);
        if (base64Fallback && currentCertStudentId === student.id) {
          imgEl.src = base64Fallback;
          imgEl.classList.remove('hidden');
          placeholderEl.classList.add('hidden');
        } else {
          imgEl.classList.add('hidden');
          placeholderEl.classList.remove('hidden');
        }
      };
    }
  } else {
    imgEl.removeAttribute('src');
    imgEl.classList.add('hidden');
    placeholderEl.classList.remove('hidden');
  }
}

async function fetchStudentPhotoBase64FromGas(student) {
  if (!student) return '';
  if (studentPhotoBase64Cache[student.id]) {
    return studentPhotoBase64Cache[student.id];
  }

  const fileId = extractDriveFileId(student.fotoUrl);
  const gasUrl = getGasWebAppUrl();
  if (!fileId || !validateGasUrl(gasUrl).valid) return '';

  try {
    const res = await fetch(gasUrl, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'getPhotoBase64',
        fileId: fileId
      })
    });
    const json = await parseGasJsonResponse(res);
    if (json.status === 'success' && json.dataUrl) {
      studentPhotoBase64Cache[student.id] = json.dataUrl;
      return json.dataUrl;
    }
  } catch (e) {
    console.warn('Gagal mengambil Base64 foto peserta dari GAS:', e);
  }
  return '';
}

async function uploadStudentPhotoToDrive(student, photoBase64, oldFotoUrl) {
  const gasUrl = getGasWebAppUrl();
  if (!validateGasUrl(gasUrl).valid) {
    showToast('Foto tersimpan sementara di perangkat. Hubungkan URL Web App agar tersimpan di Google Drive.', 'info');
    return false;
  }

  setCloudSyncIndicator('saving', 'Menyimpan pas foto peserta ke Drive...');

  try {
    const res = await fetch(gasUrl, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'saveStudentPhoto',
        studentId: student.id,
        nis: student.nis,
        nama: student.nama,
        oldFotoUrl: oldFotoUrl !== undefined ? String(oldFotoUrl || '') : String(student.fotoUrl || ''),
        photoBase64: photoBase64 || ''
      })
    });

    const json = await parseGasJsonResponse(res);
    if (json.status === 'success') {
      const resolvedFileId = json.fileId || extractDriveFileId(json.fotoUrl || json.fileUrl);
      if (photoBase64 && !resolvedFileId) {
        const debugMsg =
          'Server membalas success tanpa ID file foto.\n' +
          'URL aktif: ' + gasUrl + '\n' +
          'Panjang photoBase64 dikirim: ' + String(photoBase64).length + '\n' +
          'Respons server:\n' + JSON.stringify(json, null, 2);
        console.error(debugMsg);
        alert(debugMsg);
        throw new Error(debugMsg);
      }
      student.fotoUrl = json.fotoUrl || json.fileUrl || (resolvedFileId ? `https://lh3.googleusercontent.com/d/${resolvedFileId}=w400` : '');
      student._lastPhotoSheetUpdated = Boolean(json.sheetUpdated);
      pendingPhotoIds.delete(String(student.id));
      if (typeof pendingPhotoDeleteIds !== 'undefined') {
        pendingPhotoDeleteIds.delete(String(student.id));
      }
      if (!photoBase64) {
        delete studentPhotoBase64Cache[student.id];
      }
      if (json.folderUrl) settings.driveFolderUrl = json.folderUrl;
      if (json.photoFolderId) settings.photoFolderId = json.photoFolderId;
      if (json.photoFolderName) settings.photoFolderName = json.photoFolderName;
      if (json.photoFolderUrl) settings.photoFolderUrl = json.photoFolderUrl;
      saveLocalState();
      applySchoolBranding();

      const targetFolderName = json.photoFolderName || settings.photoFolderName || 'Foto Peserta PKL';
      setCloudSyncIndicator('saved', `Foto tersimpan di ${targetFolderName}`);
      showToast(
        photoBase64
          ? `Pas foto ${student.nama} tersimpan di folder "${targetFolderName}"!`
          : `Pas foto ${student.nama} berhasil dihapus dari "${targetFolderName}".`,
        'success'
      );
      return true;
    } else {
      throw new Error(json.message || 'Gagal menyimpan pas foto peserta');
    }
  } catch (err) {
    setCloudSyncIndicator('error', 'Gagal simpan foto ke Drive');
    showToast('Gagal menyimpan pas foto ke Drive: ' + err.message, 'error');
    return false;
  }
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const colors = {
    success: 'bg-emerald-600 text-white',
    error: 'bg-rose-600 text-white',
    info: 'bg-slate-900 text-white'
  };

  const toast = document.createElement('div');
  toast.className = `pointer-events-auto px-4 py-3 rounded-xl shadow-xl text-xs font-bold flex items-center gap-2 transition-all duration-300 ${colors[type] || colors.info}`;
  toast.textContent = message;

  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(8px)';
    setTimeout(() => toast.remove(), 300);
  }, 3500);
}