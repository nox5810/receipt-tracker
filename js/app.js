// ─── State ───────────────────────────────────────────────────────────────────
let currentTab = 'scan';
let pendingReceipt = null;
let allReceipts = [];
let historyFilter = { period: 'all', category: 'all' };
let statsView = 'month';
let chartInstance = null;
let editingReceiptId = null;

// ─── Init ─────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  await openDB();
  allReceipts = await getAllReceipts();
  initTabs();
  initScanTab();
  renderHistoryTab();
  renderStatsTab();
  updateBadge();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
});

// ─── Tabs ─────────────────────────────────────────────────────────────────────
function initTabs() {
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
}

function switchTab(tab) {
  currentTab = tab;
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  document.querySelectorAll('.tab-content').forEach(c => c.classList.toggle('active', c.id === `tab-${tab}`));
  if (tab === 'history') renderHistoryTab();
  if (tab === 'stats') renderStatsTab();
}

// ─── Scan Tab ─────────────────────────────────────────────────────────────────
function initScanTab() {
  document.getElementById('btn-camera').addEventListener('click', openCamera);
  document.getElementById('btn-file').addEventListener('click', () => document.getElementById('file-input').click());
  document.getElementById('btn-manual').addEventListener('click', openManualEntry);
  document.getElementById('file-input').addEventListener('change', handleFileSelect);
  document.getElementById('btn-ocr-cancel').addEventListener('click', closeOCRModal);
  document.getElementById('btn-ocr-save').addEventListener('click', saveOCRResult);
  document.getElementById('btn-add-item').addEventListener('click', addItemRow);
  document.getElementById('ocr-modal').addEventListener('click', (e) => {
    if (e.target === document.getElementById('ocr-modal')) closeOCRModal();
  });
  document.getElementById('receipt-total-input').addEventListener('input', recalcTotal);
}

function openCamera() {
  const input = document.getElementById('file-input');
  input.setAttribute('capture', 'environment');
  input.click();
  setTimeout(() => input.removeAttribute('capture'), 500);
}

async function handleFileSelect(e) {
  const file = e.target.files[0];
  if (!file) return;
  e.target.value = '';
  showOCRModal();
  showOCRLoading(true);
  try {
    const resized = await resizeImage(file);
    showPreviewImage(resized);
    const text = await recognizeReceipt(resized);
    const parsed = parseReceiptText(text);
    populateOCRForm(parsed);
  } catch (err) {
    console.error(err);
    alert('OCR処理でエラーが発生しました。手動で入力してください。');
    populateOCRForm({ storeName: '', total: 0, items: [] });
  } finally {
    showOCRLoading(false);
  }
}

function openManualEntry() {
  showOCRModal();
  populateOCRForm({ storeName: '', total: 0, items: [] });
}

function showOCRModal() {
  document.getElementById('ocr-modal').classList.add('active');
  document.getElementById('receipt-date-input').value = todayStr();
}

function closeOCRModal() {
  document.getElementById('ocr-modal').classList.remove('active');
  document.getElementById('preview-img').src = '';
  document.getElementById('preview-img').style.display = 'none';
  pendingReceipt = null;
  editingReceiptId = null;
}

function showOCRLoading(show) {
  document.getElementById('ocr-loading').style.display = show ? 'flex' : 'none';
  document.getElementById('ocr-form').style.display = show ? 'none' : 'block';
}

function showPreviewImage(blob) {
  const img = document.getElementById('preview-img');
  img.src = URL.createObjectURL(blob);
  img.style.display = 'block';
}

function populateOCRForm(parsed) {
  document.getElementById('receipt-store-input').value = parsed.storeName || '';
  document.getElementById('receipt-total-input').value = parsed.total || '';
  const tbody = document.getElementById('items-tbody');
  tbody.innerHTML = '';
  if (parsed.items && parsed.items.length > 0) {
    parsed.items.forEach(item => addItemRow(null, item));
  } else {
    addItemRow();
  }
}

function addItemRow(e, item = null) {
  const tbody = document.getElementById('items-tbody');
  const tr = document.createElement('tr');
  const catOptions = getAllCategories().map(c => {
    const selected = item && item.category === c ? 'selected' : '';
    return `<option value="${c}" ${selected}>${c}</option>`;
  }).join('');
  tr.innerHTML = `
    <td><input type="text" class="item-name" placeholder="商品名" value="${item ? escHtml(item.name) : ''}"></td>
    <td>
      <select class="item-cat">${catOptions}</select>
    </td>
    <td><input type="number" class="item-qty" value="${item ? item.quantity : 1}" min="1" style="width:50px"></td>
    <td><input type="number" class="item-amount" placeholder="金額" value="${item ? item.amount : ''}" min="0" oninput="recalcTotal()"></td>
    <td><button class="btn-icon btn-delete-row" onclick="this.closest('tr').remove(); recalcTotal()">✕</button></td>
  `;
  tbody.appendChild(tr);
}

function recalcTotal() {
  let sum = 0;
  document.querySelectorAll('.item-amount').forEach(inp => {
    const v = parseInt(inp.value, 10);
    if (!isNaN(v) && v > 0) sum += v;
  });
  const totalInp = document.getElementById('receipt-total-input');
  if (sum > 0) totalInp.value = sum;
}

async function saveOCRResult() {
  const date = document.getElementById('receipt-date-input').value;
  const storeName = document.getElementById('receipt-store-input').value.trim();
  const totalInput = parseInt(document.getElementById('receipt-total-input').value, 10);

  const items = [];
  document.querySelectorAll('#items-tbody tr').forEach(tr => {
    const name = tr.querySelector('.item-name').value.trim();
    const cat = tr.querySelector('.item-cat').value;
    const qty = parseInt(tr.querySelector('.item-qty').value, 10) || 1;
    const amount = parseInt(tr.querySelector('.item-amount').value, 10) || 0;
    if (name) items.push({ name, category: cat, quantity: qty, amount });
  });

  if (!date) { alert('日付を入力してください'); return; }
  if (items.length === 0) { alert('商品を1つ以上入力してください'); return; }

  const itemTotal = items.reduce((s, i) => s + i.amount, 0);
  const total = totalInput || itemTotal;

  const [y, m, d] = date.split('-');
  const receipt = {
    date,
    yearMonth: `${y}-${m}`,
    year: y,
    storeName: storeName || '店舗名なし',
    total,
    items,
    createdAt: Date.now()
  };
  if (editingReceiptId) receipt.id = editingReceiptId;

  const savedId = await saveReceipt(receipt);
  receipt.id = editingReceiptId || savedId;

  if (editingReceiptId) {
    const idx = allReceipts.findIndex(r => r.id === editingReceiptId);
    if (idx >= 0) allReceipts[idx] = receipt;
  } else {
    allReceipts.push(receipt);
  }

  closeOCRModal();
  updateBadge();
  showToast(editingReceiptId ? '更新しました' : 'レシートを保存しました');
  switchTab('history');
}

// ─── History Tab ──────────────────────────────────────────────────────────────
function renderHistoryTab() {
  const { grouped, sortedKeys } = groupReceiptsByDate(getFilteredReceipts());
  const container = document.getElementById('history-list');

  updateHistoryStats();
  populateCategoryFilter();

  if (sortedKeys.length === 0) {
    container.innerHTML = `<div class="empty-state"><span class="empty-icon">🧾</span><p>レシートがありません</p><p>📷 スキャンタブから追加してください</p></div>`;
    return;
  }

  container.innerHTML = sortedKeys.map(dateKey => {
    const receipts = grouped[dateKey];
    const dayTotal = receipts.reduce((s, r) => s + r.total, 0);
    const rows = receipts.map(r => renderReceiptCard(r)).join('');
    const [y, m, d] = dateKey.split('-');
    return `
      <div class="date-group">
        <div class="date-header">
          <span class="date-label">${m}月${d}日</span>
          <span class="day-total">${fmt(dayTotal)}円</span>
        </div>
        ${rows}
      </div>`;
  }).join('');
}

function renderReceiptCard(r) {
  const catSummary = summarizeByCategory(r.items);
  const catBadges = Object.entries(catSummary).map(([cat, amt]) => {
    const info = getCategoryInfo(cat);
    return `<span class="cat-badge" style="background:${info.bgColor};color:${info.color}">${info.icon} ${cat} ${fmt(amt)}円</span>`;
  }).join('');

  return `
    <div class="receipt-card" data-id="${r.id}">
      <div class="receipt-card-header">
        <span class="store-name">${escHtml(r.storeName)}</span>
        <span class="receipt-total">${fmt(r.total)}円</span>
      </div>
      <div class="cat-badges">${catBadges}</div>
      <div class="receipt-actions">
        <button class="btn-sm btn-edit" onclick="editReceipt(${r.id})">✏️ 編集</button>
        <button class="btn-sm btn-delete" onclick="confirmDelete(${r.id})">🗑️ 削除</button>
      </div>
    </div>`;
}

function updateHistoryStats() {
  const filtered = getFilteredReceipts();
  const total = filtered.reduce((s, r) => s + r.total, 0);
  document.getElementById('history-summary-total').textContent = `合計: ${fmt(total)}円`;
  document.getElementById('history-summary-count').textContent = `${filtered.length}件`;
}

function populateCategoryFilter() {
  const sel = document.getElementById('filter-category');
  const current = sel.value;
  sel.innerHTML = `<option value="all">全カテゴリ</option>` +
    getAllCategories().map(c => `<option value="${c}" ${current === c ? 'selected' : ''}>${c}</option>`).join('');
}

function getFilteredReceipts() {
  let receipts = [...allReceipts];
  const periodSel = document.getElementById('filter-period');
  const catSel = document.getElementById('filter-category');
  const period = periodSel ? periodSel.value : 'all';
  const cat = catSel ? catSel.value : 'all';

  const now = new Date();
  if (period === 'today') {
    receipts = receipts.filter(r => r.date === todayStr());
  } else if (period === 'week') {
    const weekAgo = new Date(now - 7 * 864e5);
    receipts = receipts.filter(r => new Date(r.date) >= weekAgo);
  } else if (period === 'month') {
    const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    receipts = receipts.filter(r => r.yearMonth === ym);
  } else if (period === 'year') {
    receipts = receipts.filter(r => r.year === String(now.getFullYear()));
  }

  if (cat !== 'all') {
    receipts = receipts.filter(r => r.items.some(i => i.category === cat));
  }

  return receipts.sort((a, b) => b.date.localeCompare(a.date));
}

function groupReceiptsByDate(receipts) {
  const grouped = {};
  receipts.forEach(r => {
    if (!grouped[r.date]) grouped[r.date] = [];
    grouped[r.date].push(r);
  });
  const sortedKeys = Object.keys(grouped).sort((a, b) => b.localeCompare(a));
  return { grouped, sortedKeys };
}

function summarizeByCategory(items) {
  const result = {};
  items.forEach(i => {
    if (!result[i.category]) result[i.category] = 0;
    result[i.category] += i.amount;
  });
  return result;
}

function editReceipt(id) {
  const r = allReceipts.find(r => r.id === id);
  if (!r) return;
  editingReceiptId = id;
  showOCRModal();
  document.getElementById('receipt-date-input').value = r.date;
  populateOCRForm({ storeName: r.storeName, total: r.total, items: r.items });
  document.getElementById('receipt-total-input').value = r.total;
}

async function confirmDelete(id) {
  if (!confirm('このレシートを削除しますか？')) return;
  await deleteReceipt(id);
  allReceipts = allReceipts.filter(r => r.id !== id);
  updateBadge();
  renderHistoryTab();
  showToast('削除しました');
}

// ─── Stats Tab ────────────────────────────────────────────────────────────────
function renderStatsTab() {
  const view = document.querySelector('.period-btn.active')?.dataset.period || 'month';
  statsView = view;
  const receipts = getStatsReceipts(view);
  const total = receipts.reduce((s, r) => s + r.total, 0);
  const foodTotal = receipts.reduce((s, r) => s + r.items.filter(i => i.category === '食品').reduce((a, i) => a + i.amount, 0), 0);

  document.getElementById('stats-total').textContent = `${fmt(total)}円`;
  document.getElementById('stats-food').textContent = `食費: ${fmt(foodTotal)}円`;
  document.getElementById('stats-count').textContent = `${receipts.length}件`;

  renderCategoryChart(receipts);
  renderTimeline(receipts, view);
}

function getStatsReceipts(view) {
  const now = new Date();
  if (view === 'day') {
    return allReceipts.filter(r => r.date === todayStr());
  } else if (view === 'month') {
    const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    return allReceipts.filter(r => r.yearMonth === ym);
  } else {
    return allReceipts.filter(r => r.year === String(now.getFullYear()));
  }
}

function renderCategoryChart(receipts) {
  const ctx = document.getElementById('cat-chart').getContext('2d');
  const catTotals = {};
  receipts.forEach(r => {
    r.items.forEach(i => {
      catTotals[i.category] = (catTotals[i.category] || 0) + i.amount;
    });
  });

  const labels = Object.keys(catTotals);
  const data = Object.values(catTotals);
  const colors = labels.map(l => getCategoryInfo(l).color);

  if (chartInstance) chartInstance.destroy();

  if (data.length === 0) {
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.font = '16px sans-serif';
    ctx.fillStyle = '#999';
    ctx.textAlign = 'center';
    ctx.fillText('データがありません', ctx.canvas.width / 2, ctx.canvas.height / 2);
    return;
  }

  chartInstance = new Chart(ctx, {
    type: 'doughnut',
    data: { labels, datasets: [{ data, backgroundColor: colors, borderWidth: 2 }] },
    options: {
      responsive: true,
      plugins: {
        legend: { position: 'bottom', labels: { font: { size: 12 } } },
        tooltip: {
          callbacks: {
            label: (ctx) => `${ctx.label}: ${fmt(ctx.parsed)}円 (${Math.round(ctx.parsed / ctx.dataset.data.reduce((a, b) => a + b, 0) * 100)}%)`
          }
        }
      }
    }
  });

  const detailEl = document.getElementById('cat-detail');
  detailEl.innerHTML = labels.map((l, i) => {
    const info = getCategoryInfo(l);
    const pct = Math.round(data[i] / data.reduce((a, b) => a + b, 0) * 100);
    return `<div class="cat-detail-row" style="border-left:4px solid ${info.color}">
      <span>${info.icon} ${l}</span>
      <span>${fmt(data[i])}円 (${pct}%)</span>
    </div>`;
  }).join('');
}

function renderTimeline(receipts, view) {
  const el = document.getElementById('timeline-list');
  if (view === 'day') {
    el.innerHTML = receipts.map(r => `
      <div class="timeline-row">
        <span>${escHtml(r.storeName)}</span>
        <span>${fmt(r.total)}円</span>
      </div>`).join('') || '<p class="no-data">今日の買い物はまだありません</p>';
    return;
  }

  const grouped = {};
  receipts.forEach(r => {
    const key = view === 'month' ? r.date : r.yearMonth;
    grouped[key] = (grouped[key] || 0) + r.total;
  });

  const sorted = Object.keys(grouped).sort();
  el.innerHTML = sorted.map(k => {
    const label = view === 'month'
      ? `${k.split('-')[2]}日`
      : `${parseInt(k.split('-')[1], 10)}月`;
    return `<div class="timeline-row"><span>${label}</span><span>${fmt(grouped[k])}円</span></div>`;
  }).join('') || '<p class="no-data">データがありません</p>';
}

// ─── Helpers ─────────────────────────────────────────────────────────────────
function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function fmt(n) {
  return (n || 0).toLocaleString('ja-JP');
}

function escHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function showToast(msg) {
  const toast = document.getElementById('toast');
  toast.textContent = msg;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 2500);
}

function updateBadge() {
  const count = allReceipts.length;
  document.getElementById('badge-count').textContent = count > 0 ? count : '';
}

// ─── Filter event listeners (will be set after DOM ready) ─────────────────────
document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('filter-period').addEventListener('change', renderHistoryTab);
  document.getElementById('filter-category').addEventListener('change', renderHistoryTab);

  document.querySelectorAll('.period-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.period-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      renderStatsTab();
    });
  });
});
